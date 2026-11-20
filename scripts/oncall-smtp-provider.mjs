import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { atomicWrite, readSealed, seal } from "./oncall-run-store.mjs";
import { EMAIL_PLAN, renderDrillEmail } from "./oncall-email-provider.mjs";
import {
  assertSmtpGate,
  smtpConfiguration,
  digest,
  smtpFail,
} from "./oncall-smtp-config.mjs";
import { sendSmtp } from "./oncall-smtp-transport.mjs";

/** Existing provider contract, with durable transport receipts in the RunStore.
 * Connection injection is for local protocol tests only, never a CLI/env option.
 */
export function createSmtpEmailProvider({
  store,
  env = process.env,
  now = () => new Date().toISOString(),
  Connection,
} = {}) {
  const directory = join(store.directory, "smtp");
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
    const config = smtpConfiguration(env),
      current = state();
    assertSmtpGate({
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
    if (key !== current.correlation_key) smtpFail("CORRELATION_MISMATCH");
    const r = read(action);
    if (!r) return null;
    if (r.transport_result !== "SMTP_ACCEPTED" || r.ambiguity_state !== "NONE")
      smtpFail("SMTP_OPERATOR_REVIEW_REQUIRED");
    return {
      accepted: true,
      correlationId: current.correlation_key,
      incidentKey: current.correlation_key,
      providerIncidentRef: current.correlation_key,
      incidentCount: 1,
      eventAction: action,
      receivedAt: r.server_accept_timestamp,
      evidenceType: "smtp_server_acceptance",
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
      payload?.cc !== undefined ||
      payload?.bcc !== undefined ||
      payload?.to !== undefined ||
      payload?.envelope !== undefined ||
      payload?.headers !== undefined
    )
      smtpFail("SMTP_CC_BCC_FORBIDDEN");
    const payloadHash = digest(payload),
      { config, current } = gate(action, payloadHash);
    if (
      payload.correlationId !== current.correlation_key ||
      payload.eventAction !== action
    )
      smtpFail("CORRELATION_MISMATCH");
    const recipient = action === "escalation" ? config.backup : config.primary;
    if (payload.recipient !== undefined && payload.recipient !== recipient)
      smtpFail("RECIPIENT_REJECTED");
    for (const kind of ["trigger", "escalation", "resolve"]) {
      if (read(kind)?.ambiguity_state === "OPERATOR_REVIEW_REQUIRED")
        smtpFail("SMTP_OPERATOR_REVIEW_REQUIRED");
    }
    if (read(action)) smtpFail("DUPLICATE_EMAIL");
    if (
      action !== "trigger" &&
      read("trigger")?.transport_result !== "SMTP_ACCEPTED"
    )
      smtpFail("TRIGGER_REQUIRED");
    if (action === "escalation") {
      if (timelyAck(current)) return null;
      if (
        Date.parse(now()) <
        Date.parse(read("trigger").server_accept_timestamp) +
          EMAIL_PLAN.ack_deadline_ms
      )
        smtpFail("ACK_DEADLINE_NOT_REACHED");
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
    const messageId = `<${digest([current.drill_id, current.correlation_key, action])}@meterwerk-drill.invalid>`;
    const intent = {
      provider: "smtp",
      classification: action,
      drill_id: current.drill_id,
      correlation_key: current.correlation_key,
      provider_message_id: messageId,
      message_id_source: "CLIENT_GENERATED_RFC5322",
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
      smtpFail("SMTP_OPERATOR_REVIEW_REQUIRED");
    }
    atomicWrite(recordPath(action, "intent"), seal(intent));
    const remaining =
      Date.parse(current.live_approval.window_end) - Date.parse(now());
    const result = await sendSmtp({
      config,
      mail: {
        ...template,
        from: config.from,
        to: recipient,
        messageId,
        timestamp,
        drillId: current.drill_id,
        correlationKey: current.correlation_key,
      },
      signal,
      timeoutMs: Math.min(10000, Math.max(1, remaining)),
      Connection,
      beforeEnvelope: () => {
        gate(action, payloadHash);
        if (signal?.aborted) smtpFail("SMTP_ABORTED");
      },
    });
    const evidence = {
      ...intent,
      ...result,
      server_accept_timestamp:
        result.transport_result === "SMTP_ACCEPTED" ? now() : null,
    };
    atomicWrite(recordPath(action, "result"), seal(evidence));
    if (result.transport_result !== "SMTP_ACCEPTED")
      smtpFail(
        result.ambiguity_state === "OPERATOR_REVIEW_REQUIRED"
          ? "SMTP_OPERATOR_REVIEW_REQUIRED"
          : "SMTP_TRANSPORT_FAILED",
      );
    return receipt(action, current.correlation_key);
  };
  return Object.freeze({
    id: "smtp",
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
        smtpFail("HUMAN_ACK_INVALID");
    },
    emailEvidence: (runnerEvidence = {}) => {
      const trigger = read("trigger"),
        escalation = read("escalation"),
        resolved = read("resolve");
      const primary = runnerEvidence.humanEvents?.find(
        (e) => e.event === "ACK" && e.actorRef === "primary-recipient",
      );
      return {
        provider: "smtp",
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
          (trigger?.transport_result === "SMTP_ACCEPTED" &&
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
