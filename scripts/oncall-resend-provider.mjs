import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { atomicWrite, readSealed, seal } from "./oncall-run-store.mjs";
import { EMAIL_PLAN, renderDrillEmail } from "./oncall-email-provider.mjs";
import {
  assertResendGate,
  resendConfiguration,
  digest,
  resendFail,
} from "./oncall-resend-config.mjs";
import { sendResend } from "./oncall-resend-transport.mjs";
import { RESEND_TRANSPORT_TIMEOUT_MS } from "./oncall-timeouts.mjs";

/** Existing provider contract, with durable transport receipts in the RunStore.
 * Request injection is for local mocks only, never a CLI/env option.
 */
export function createResendEmailProvider({
  store,
  env = process.env,
  now = () => new Date().toISOString(),
  request,
} = {}) {
  const directory = join(store.directory, "resend");
  mkdirSync(directory, { recursive: true });
  const recordPath = (action, kind) => join(directory, action, `${kind}.json`);
  const read = (action) => {
    if (!existsSync(join(directory, action))) return null;
    if (!existsSync(recordPath(action, "intent")))
      return {
        classification: action,
        transport_result: "AMBIGUOUS",
        ambiguity_state: "OPERATOR_REVIEW_REQUIRED",
      };
    const intent = readSealed(recordPath(action, "intent")).data;
    return existsSync(recordPath(action, "result"))
      ? readSealed(recordPath(action, "result")).data
      : {
          ...intent,
          transport_result: "AMBIGUOUS",
          ambiguity_state: "OPERATOR_REVIEW_REQUIRED",
        };
  };
  const state = () => store.loadForTransport();
  const gate = (action, payloadHash) => {
    const config = resendConfiguration(env),
      current = state();
    assertResendGate({
      config,
      env,
      state: current,
      now: now(),
      action,
      payloadHash,
    });
    return { config, current };
  };
  const receipt = (action, key) => {
    const current = state();
    if (key !== current.correlation_key) resendFail("CORRELATION_MISMATCH");
    const r = read(action);
    if (!r) return null;
    if (
      r.transport_result !== "RESEND_ACCEPTED" ||
      r.ambiguity_state !== "NONE"
    )
      resendFail("RESEND_OPERATOR_REVIEW_REQUIRED");
    return {
      accepted: true,
      correlationId: current.correlation_key,
      incidentKey: current.correlation_key,
      providerIncidentRef: current.correlation_key,
      incidentCount: 1,
      eventAction: action,
      receivedAt: r.server_accept_timestamp,
      evidenceType: "resend_api_acceptance",
      payloadSha256: r.payload_sha256,
      provider_message_id: r.provider_message_id,
    };
  };
  const timelyAck = (current) =>
    current.evidence.humanEvents.some(
      (event) =>
        event.event === "ACK" &&
        event.ackKind === "human_ack" &&
        event.actorRef === "primary-recipient" &&
        Number.isFinite(Date.parse(event.occurredAtUtc)) &&
        Date.parse(event.occurredAtUtc) >=
          Date.parse(read("trigger")?.server_accept_timestamp) &&
        Date.parse(event.occurredAtUtc) <=
          Date.parse(read("trigger")?.server_accept_timestamp) +
            EMAIL_PLAN.ack_deadline_ms,
    );
  const send = async (action, payload, { signal } = {}) => {
    if (
      payload?.from !== undefined ||
      payload?.cc !== undefined ||
      payload?.bcc !== undefined ||
      payload?.to !== undefined ||
      payload?.envelope !== undefined ||
      payload?.headers !== undefined
    )
      resendFail("RESEND_CC_BCC_FORBIDDEN");
    const payloadHash = digest(payload),
      { config, current } = gate(action, payloadHash);
    if (
      payload.correlationId !== current.correlation_key ||
      payload.eventAction !== action
    )
      resendFail("CORRELATION_MISMATCH");
    const recipient = action === "escalation" ? config.backup : config.primary;
    if (payload.recipient !== undefined && payload.recipient !== recipient)
      resendFail("RECIPIENT_REJECTED");
    for (const kind of ["trigger", "escalation", "resolve"]) {
      if (read(kind)?.ambiguity_state === "OPERATOR_REVIEW_REQUIRED")
        resendFail("RESEND_OPERATOR_REVIEW_REQUIRED");
    }
    if (read(action)) resendFail("DUPLICATE_EMAIL");
    if (
      action !== "trigger" &&
      read("trigger")?.transport_result !== "RESEND_ACCEPTED"
    )
      resendFail("TRIGGER_REQUIRED");
    if (action === "escalation") {
      if (timelyAck(current)) return null;
      if (
        Date.parse(now()) <
        Date.parse(read("trigger").server_accept_timestamp) +
          EMAIL_PLAN.ack_deadline_ms
      )
        resendFail("ACK_DEADLINE_NOT_REACHED");
    }
    const timestamp = now();
    const template = renderDrillEmail(
      {
        ...EMAIL_PLAN,
        drillId: current.drill_id,
        correlationKey: current.correlation_key,
        environment: current.environment,
      },
      action,
      timestamp,
    );
    const idempotencyKey = digest([
      "resend",
      current.drill_id,
      current.correlation_key,
      action,
    ]);
    const intent = {
      provider: "resend",
      classification: action,
      drill_id: current.drill_id,
      correlation_key: current.correlation_key,
      provider_message_id: null,
      message_id_source: "PROVIDER_RESPONSE",
      idempotency_key: idempotencyKey,
      send_attempt_timestamp: timestamp,
      server_accept_timestamp: null,
      recipient,
      transport_result: "PENDING",
      ambiguity_state: "OPERATOR_REVIEW_REQUIRED",
      payload_sha256: payloadHash,
    };
    // Exclusive reservation survives process termination, forbidding blind retries.
    try {
      mkdirSync(join(directory, action));
    } catch {
      resendFail("RESEND_OPERATOR_REVIEW_REQUIRED");
    }
    atomicWrite(recordPath(action, "intent"), seal(intent));
    const remaining =
      Date.parse(current.live_approval.window_end) - Date.parse(now());
    const result = await sendResend({
      config,
      mail: {
        ...template,
        from: config.from,
        to: recipient,
        idempotencyKey,
        timestamp,
        drillId: current.drill_id,
        correlationKey: current.correlation_key,
      },
      signal,
      timeoutMs: Math.min(RESEND_TRANSPORT_TIMEOUT_MS, Math.max(1, remaining)),
      request,
      beforeRequest: () => {
        gate(action, payloadHash);
        if (signal?.aborted) resendFail("RESEND_ABORTED");
      },
    });
    const evidence = {
      ...intent,
      ...result,
      server_accept_timestamp:
        result.transport_result === "RESEND_ACCEPTED" ? now() : null,
    };
    atomicWrite(recordPath(action, "result"), seal(evidence));
    if (result.transport_result === "TIMEOUT") resendFail("TIMEOUT_UNKNOWN");
    if (result.transport_result !== "RESEND_ACCEPTED")
      resendFail(
        result.ambiguity_state === "OPERATOR_REVIEW_REQUIRED"
          ? "RESEND_OPERATOR_REVIEW_REQUIRED"
          : "RESEND_TRANSPORT_FAILED",
      );
    return receipt(action, current.correlation_key);
  };
  return Object.freeze({
    id: "resend",
    scope: "external",
    capabilities: Object.freeze({
      trigger: true,
      receipt: true,
      resolve: true,
      resolveReceipt: true,
      acknowledge: false,
    }),
    precheck: () => {
      gate();
      return true;
    },
    trigger: (payload, options) => send("trigger", payload, options),
    resolve: (payload, options) => send("resolve", payload, options),
    getReceipt: (key) => receipt("trigger", key),
    getResolveReceipt: (key) => receipt("resolve", key),
    escalate: (_value, options) => {
      const current = state();
      return send(
        "escalation",
        { correlationId: current.correlation_key, eventAction: "escalation" },
        options,
      );
    },
    validateHumanAck: (input) => {
      const backup = input?.actorRef === "backup-recipient";
      const current = state();
      if (
        input?.kind !== "human_ack" ||
        input.recipient !==
          (backup
            ? EMAIL_PLAN.backup_recipient
            : EMAIL_PLAN.primary_recipient) ||
        (!backup && input.actorRef !== "primary-recipient") ||
        (backup &&
          (input.runId !== current.run_id ||
            input.correlationKey !== current.correlation_key)) ||
        input.identityConfirmed !== true
      )
        resendFail("HUMAN_ACK_INVALID");
    },
    emailEvidence: (runnerEvidence = {}) => {
      const trigger = read("trigger"),
        escalation = read("escalation"),
        resolved = read("resolve");
      const primary = runnerEvidence.humanEvents?.find(
        (e) => e.event === "ACK" && e.actorRef === "primary-recipient",
      );
      return {
        provider: "resend",
        email_from: EMAIL_PLAN.email_from,
        primary_recipient: EMAIL_PLAN.primary_recipient,
        backup_recipient: EMAIL_PLAN.backup_recipient,
        backup_independent:
          EMAIL_PLAN.email_from !== EMAIL_PLAN.backup_recipient,
        provider_message_id: trigger?.provider_message_id ?? null,
        trigger_subject: trigger?.send_attempt_timestamp
          ? renderDrillEmail(
              {
                ...EMAIL_PLAN,
                drillId: trigger.drill_id,
                correlationKey: trigger.correlation_key,
                environment: "drill",
              },
              "trigger",
              trigger.send_attempt_timestamp,
            ).subject
          : null,
        trigger_send_timestamp: trigger?.send_attempt_timestamp ?? null,
        transport_result: trigger?.transport_result ?? null,
        primary_ack_timestamp: primary?.occurredAtUtc ?? null,
        escalation_required:
          !!escalation ||
          (trigger?.transport_result === "RESEND_ACCEPTED" &&
            (!primary ||
              Date.parse(primary.occurredAtUtc) >
                Date.parse(trigger.server_accept_timestamp) +
                  EMAIL_PLAN.ack_deadline_ms) &&
            Date.parse(resolved?.server_accept_timestamp ?? now()) >=
              Date.parse(trigger.server_accept_timestamp) +
                EMAIL_PLAN.ack_deadline_ms),
        escalation_timestamp: escalation?.server_accept_timestamp ?? null,
        escalation_message_id: escalation?.provider_message_id ?? null,
        resolve_message_id: resolved?.provider_message_id ?? null,
        resolve_timestamp: resolved?.server_accept_timestamp ?? null,
        transportEvents: [trigger, escalation, resolved].filter(Boolean),
      };
    },
  });
}
