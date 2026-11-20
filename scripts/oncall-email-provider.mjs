import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { z } from "zod";
import { atomicWrite, readSealed, seal } from "./oncall-run-store.mjs";

export const EMAIL_PLAN = Object.freeze({
  email_from: "alerts@alerts.meterwerk.store",
  primary_recipient: "mahsa.serajian02@gmail.com",
  backup_recipient: "mahsa.serajian@fesch-elektrotechnik.de",
  // Expired historical window; not a current live approval. A future drill
  // requires a newly approved versioned window and matching RunStore approval.
  window_start: "2026-11-16T09:00:00.000Z",
  window_end: "2026-11-16T09:30:00.000Z",
  timezone: "Europe/Berlin",
  ack_deadline_ms: 300000,
});
const identifier = z.string().regex(/^[A-Za-z0-9._:-]{1,120}$/);
const utc = z
  .string()
  .refine(
    (v) => Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v,
  );
const configSchema = z
  .object({
    drillId: identifier,
    correlationKey: identifier,
    environment: z.literal("synthetic").default("synthetic"),
    email_from: z.email(),
    primary_recipient: z.email(),
    backup_recipient: z.email(),
    window_start: utc,
    window_end: utc,
    timezone: z.literal("Europe/Berlin"),
    ack_deadline_ms: z.literal(300000),
  })
  .strict();
const fail = (code) => {
  throw new Error(code);
};
const hash = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

// Necessary live prerequisites only. Even a complete set cannot enable transport.
export function assertEmailLiveGate(config = {}, env = {}) {
  if (config.liveApproval !== true) fail("LIVE_APPROVAL_REQUIRED");
  if (!env.ONCALL_EMAIL_PROVIDER || !env.ONCALL_EMAIL_ENDPOINT)
    fail("PROVIDER_UNCONFIGURED");
  if (
    !env.ONCALL_EMAIL_API_TOKEN &&
    !(env.ONCALL_SMTP_USER && env.ONCALL_SMTP_PASSWORD)
  )
    fail("EMAIL_CREDENTIALS_REQUIRED");
  configSchema.parse(config.email);
  if (config.confirmedWindow !== true) fail("CONFIRMED_WINDOW_REQUIRED");
  if (env.ONCALL_EMAIL_SEND !== "YES") fail("EXPLICIT_SEND_SWITCH_REQUIRED");
  fail("LIVE_PROVIDER_NOT_IMPLEMENTED");
}

/** Local file mail capture implementing the existing provider contract.
 * No injected transport, socket, DNS, credentials or live mode is accepted.
 * Immutable sealed records are the local transport's authoritative receipts.
 */
export function createEmailProvider(
  input,
  { directory, now = () => new Date().toISOString(), mode = "DRY_RUN" } = {},
) {
  if (mode !== "DRY_RUN") fail("LIVE_APPROVAL_REQUIRED");
  const config = configSchema.parse(input);
  if (Date.parse(config.window_end) <= Date.parse(config.window_start))
    fail("INVALID_WINDOW");
  mkdirSync(directory, { recursive: true });
  const binding = join(directory, "email-binding.json");
  if (existsSync(binding)) {
    if (hash(readSealed(binding).data) !== hash(config))
      fail("EMAIL_BINDING_CHANGED");
  } else atomicWrite(binding, seal(config));
  const path = (action) => join(directory, `email-${action}.json`);
  const read = (action) =>
    existsSync(path(action)) ? readSealed(path(action)).data : null;
  const time = () => utc.parse(now());
  const checkKey = (key) => {
    if (key !== config.correlationKey) fail("CORRELATION_MISMATCH");
  };
  const send = (action, payload, recipient) => {
    checkKey(payload.correlationId);
    if (payload.eventAction !== action && action !== "escalation")
      fail("INVALID_ACTION");
    if (
      recipient !==
      (action === "escalation"
        ? config.backup_recipient
        : config.primary_recipient)
    )
      fail("RECIPIENT_REJECTED");
    if (read(action)) fail("DUPLICATE_EMAIL");
    if (action !== "trigger" && !read("trigger")) fail("TRIGGER_REQUIRED");
    const at = time();
    const { subject, body } = renderDrillEmail(config, action, at);
    const record = {
      action,
      correlationId: config.correlationKey,
      incidentKey: config.correlationKey,
      eventAction: action,
      providerIncidentRef: config.correlationKey,
      incidentCount: 1,
      accepted: true,
      receivedAt: at,
      evidenceType: "local_provider_receipt",
      payloadSha256: hash(payload),
      provider_message_id: `capture:${action}:${config.drillId}`,
      from: config.email_from,
      to: recipient,
      subject,
      body,
      transport_result: "LOCAL_CAPTURE_ONLY",
    };
    try {
      atomicWrite(path(action), seal(record));
    } catch {
      fail("EMAIL_CAPTURE_FAILED");
    }
    return structuredClone(record);
  };
  const timelyAck = () => {
    const ack = read("ack"),
      trigger = read("trigger");
    return (
      !!ack &&
      !!trigger &&
      Date.parse(ack.timestamp) <=
        Date.parse(trigger.receivedAt) + config.ack_deadline_ms
    );
  };
  return Object.freeze({
    id: "local-email-capture",
    scope: "loopback",
    capabilities: Object.freeze({
      trigger: true,
      receipt: true,
      resolve: true,
      resolveReceipt: true,
      acknowledge: false,
    }),
    trigger: (payload) =>
      send("trigger", payload, payload.recipient ?? config.primary_recipient),
    resolve: (payload) =>
      send("resolve", payload, payload.recipient ?? config.primary_recipient),
    getReceipt: (key) => {
      checkKey(key);
      return read("trigger");
    },
    getResolveReceipt: (key) => {
      checkKey(key);
      return read("resolve");
    },
    validatePrimaryAck(input) {
      const ack = read("ack");
      if (
        !ack ||
        ack.kind !== input.kind ||
        ack.timestamp !== input.acknowledgedAtUtc ||
        ack.evidenceRef !== input.evidenceRef ||
        ack.correlationKey !== input.correlationKey
      )
        fail("HUMAN_ACK_INVALID");
    },
    recordPrimaryAck(input) {
      const ack = z
        .object({
          kind: z.literal("synthetic_human_ack"),
          recipient: z.email(),
          correlationKey: identifier,
          timestamp: utc,
          evidenceRef: identifier,
        })
        .strict()
        .parse(input);
      checkKey(ack.correlationKey);
      const trigger = read("trigger");
      if (ack.recipient !== config.primary_recipient)
        fail("RECIPIENT_REJECTED");
      if (
        !trigger ||
        read("resolve") ||
        Date.parse(ack.timestamp) < Date.parse(trigger.receivedAt) ||
        Date.parse(ack.timestamp) > Date.parse(time())
      )
        fail("HUMAN_ACK_INVALID");
      if (read("ack")) fail("DUPLICATE_ACK");
      atomicWrite(path("ack"), seal(ack));
    },
    escalate() {
      const trigger = read("trigger");
      if (!trigger) fail("TRIGGER_REQUIRED");
      if (read("resolve")) fail("RUN_TERMINAL");
      if (timelyAck()) return null;
      if (
        Date.parse(time()) <
        Date.parse(trigger.receivedAt) + config.ack_deadline_ms
      )
        fail("ACK_DEADLINE_NOT_REACHED");
      return send(
        "escalation",
        { correlationId: config.correlationKey, eventAction: "escalation" },
        config.backup_recipient,
      );
    },
    emailEvidence() {
      const trigger = read("trigger"),
        escalation = read("escalation"),
        resolve = read("resolve"),
        ack = read("ack");
      return {
        email_from: config.email_from,
        primary_recipient: config.primary_recipient,
        backup_recipient: config.backup_recipient,
        provider_message_id: trigger?.provider_message_id ?? null,
        trigger_subject: trigger?.subject ?? null,
        trigger_send_timestamp: trigger?.receivedAt ?? null,
        transport_result: trigger?.transport_result ?? null,
        primary_ack_timestamp: ack?.timestamp ?? null,
        escalation_required:
          !!trigger &&
          !timelyAck() &&
          Date.parse(resolve?.receivedAt ?? time()) >=
            Date.parse(trigger.receivedAt) + config.ack_deadline_ms,
        escalation_timestamp: escalation?.receivedAt ?? null,
        escalation_message_id: escalation?.provider_message_id ?? null,
        resolve_message_id: resolve?.provider_message_id ?? null,
        resolve_timestamp: resolve?.receivedAt ?? null,
        backup_independent: config.email_from !== config.backup_recipient,
        synthetic: true,
        real: false,
      };
    },
  });
}

export function renderDrillEmail(config, action, at) {
  const subject =
    action === "resolve"
      ? `[METERWERK TEST/DRILL RESOLVED] ${config.drillId}`
      : `[METERWERK TEST/DRILL] ${config.drillId} – ${action === "escalation" ? "ESCALATION – " : ""}Critical Alert`;
  const body = [
    "TEST / DRILL – KEINE ECHTE STÖRUNG",
    `Drill-ID: ${config.drillId}`,
    `Environment: ${config.environment}`,
    `Correlation-Key: ${config.correlationKey}`,
    `Severity: ${action === "resolve" ? "info" : "critical"}`,
    `UTC: ${at}`,
    `Lokale Zeit: ${new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "long", timeZone: config.timezone }).format(new Date(at))} (${config.timezone})`,
    action === "resolve"
      ? "Test beendet. Keine Störung; keine weitere Aktion erforderlich."
      : action === "trigger"
        ? `Bitte innerhalb von 5 Minuten mit ACK ${config.drillId} antworten.`
        : `Kein rechtzeitiges Primary ACK dokumentiert. Bitte Drill übernehmen und mit ACK ${config.drillId} antworten.`,
  ].join("\n");
  return { subject, body };
}
