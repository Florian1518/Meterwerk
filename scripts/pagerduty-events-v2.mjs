import { appendFileSync, chmodSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

const ENDPOINT = "https://events.pagerduty.com/v2/enqueue";
const SAFE_DIAGNOSTIC_FIELDS = new Set([
  "lastHeartbeatAtUtc",
  "observedAgeMs",
  "thresholdMs",
  "sourceId",
  "runbookId",
]);
const SAFE_SOURCE_IDS = new Set([
  "pagerduty-provider-probe",
  "isolated-heartbeat-01",
]);
const SAFE_RUNBOOK_IDS = new Set([
  "PAGERDUTY-NON-PRODUCTION-PROBE",
  "DRILL-STALE-PIPELINE",
]);

function fail(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function isUtc(value) {
  return (
    typeof value === "string" &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value
  );
}

function isId(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 120 &&
    /^[A-Za-z0-9._:-]+$/.test(value)
  );
}

function isIncidentId(value) {
  return (
    typeof value === "string" &&
    /^(?:pd-probe:\d{1,20}|drill:stale-pipeline:[a-z0-9-]{1,80}|operator-drill:stale-pipeline:\d{8}T\d{9}Z)$/.test(
      value,
    )
  );
}

function safeDiagnosticContext(value) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw fail("PAGERDUTY_INVALID_ENVELOPE");
  for (const key of Object.keys(value)) {
    if (!SAFE_DIAGNOSTIC_FIELDS.has(key))
      throw fail("PAGERDUTY_UNSAFE_DIAGNOSTIC_FIELD");
  }
  const result = {};
  if (value.lastHeartbeatAtUtc !== undefined) {
    if (!isUtc(value.lastHeartbeatAtUtc))
      throw fail("PAGERDUTY_INVALID_ENVELOPE");
    result.lastHeartbeatAtUtc = value.lastHeartbeatAtUtc;
  }
  for (const key of ["observedAgeMs", "thresholdMs"]) {
    if (value[key] !== undefined) {
      if (!Number.isSafeInteger(value[key]) || value[key] < 0)
        throw fail("PAGERDUTY_INVALID_ENVELOPE");
      result[key] = value[key];
    }
  }
  for (const key of ["sourceId", "runbookId"]) {
    if (value[key] !== undefined) {
      const allowed = key === "sourceId" ? SAFE_SOURCE_IDS : SAFE_RUNBOOK_IDS;
      if (!allowed.has(value[key])) throw fail("PAGERDUTY_INVALID_ENVELOPE");
      result[key] = value[key];
    }
  }
  if (Object.keys(result).length === 0)
    throw fail("PAGERDUTY_INVALID_ENVELOPE");
  return Object.freeze(result);
}

/** Build a PagerDuty Events API v2 trigger body without a routing key. */
export function buildTriggerEnvelope(input) {
  const expected = new Set([
    "incidentId",
    "correlationId",
    "environment",
    "classification",
    "incidentAtUtc",
    "detectedAtUtc",
    "diagnosticContext",
  ]);
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !expected.has(key)) ||
    Object.keys(input).length !== expected.size ||
    !isIncidentId(input.incidentId) ||
    input.correlationId !== input.incidentId ||
    input.environment !== "non-production-drill" ||
    input.classification !== "STALE_PIPELINE" ||
    !isUtc(input.incidentAtUtc) ||
    !isUtc(input.detectedAtUtc) ||
    Date.parse(input.detectedAtUtc) < Date.parse(input.incidentAtUtc)
  )
    throw fail("PAGERDUTY_INVALID_ENVELOPE");

  const diagnosticContext = safeDiagnosticContext(input.diagnosticContext);
  const source = diagnosticContext.sourceId ?? "meterwerk-non-production";
  const summary = `Meterwerk non-production STALE_PIPELINE [${input.incidentId}]`;
  if (summary.length > 1024) throw fail("PAGERDUTY_INVALID_ENVELOPE");

  return Object.freeze({
    event_action: "trigger",
    dedup_key: input.incidentId,
    payload: Object.freeze({
      summary,
      source,
      severity: "warning",
      timestamp: input.incidentAtUtc,
      custom_details: Object.freeze({
        environment: input.environment,
        classification: input.classification,
        correlationId: input.correlationId,
        incidentAtUtc: input.incidentAtUtc,
        detectedAtUtc: input.detectedAtUtc,
        diagnosticContext,
      }),
    }),
  });
}

function validateRoutingKey(routingKey) {
  if (typeof routingKey !== "string" || routingKey.length === 0)
    throw fail("PAGERDUTY_CREDENTIAL_MISSING");
  if (!/^[A-Fa-f0-9]{32}$/.test(routingKey))
    throw fail("PAGERDUTY_CREDENTIAL_INVALID");
}

function audit(auditPath, record) {
  if (typeof auditPath !== "string" || auditPath.length === 0)
    throw fail("PAGERDUTY_AUDIT_UNAVAILABLE");
  try {
    mkdirSync(dirname(auditPath), { recursive: true, mode: 0o700 });
    appendFileSync(auditPath, `${JSON.stringify(record)}\n`, {
      encoding: "utf8",
      mode: 0o600,
      flag: "a",
    });
    chmodSync(auditPath, 0o600);
  } catch {
    throw fail("PAGERDUTY_AUDIT_UNAVAILABLE");
  }
}

/** Append a deliberately small, credential-free provider probe record. */
export function appendPagerDutyProbeAudit(auditPath, input) {
  const allowed = new Set([
    "type",
    "runId",
    "incidentId",
    "atUtc",
    "reasonCode",
  ]);
  if (
    !input ||
    typeof input !== "object" ||
    Object.keys(input).some((key) => !allowed.has(key))
  )
    throw fail("PAGERDUTY_AUDIT_RECORD_INVALID");
  const { type, runId, incidentId, atUtc, reasonCode } = input;
  if (
    ![
      "PAGERDUTY_PROVIDER_PROBE_STARTED",
      "PAGERDUTY_PROVIDER_PROBE_FAILED",
    ].includes(type) ||
    !/^\d{1,20}$/.test(runId ?? "") ||
    !isIncidentId(incidentId) ||
    !isUtc(atUtc) ||
    (type === "PAGERDUTY_PROVIDER_PROBE_FAILED" &&
      ![
        "PAGERDUTY_CREDENTIAL_MISSING",
        "PAGERDUTY_CREDENTIAL_INVALID",
        "PAGERDUTY_PROBE_NOT_CONFIRMED",
      ].includes(reasonCode))
  )
    throw fail("PAGERDUTY_AUDIT_RECORD_INVALID");
  audit(auditPath, {
    type,
    runId,
    incidentId,
    correlationId: incidentId,
    classification: "STALE_PIPELINE",
    environment: "non-production-drill",
    probeOnly: true,
    atUtc,
    ...(reasonCode ? { reasonCode } : {}),
  });
}

/**
 * Send one trigger. A PagerDuty 202 is recorded as provider acceptance only,
 * never as confirmed operator delivery or receipt. All errors are secret-free.
 */
export async function dispatchPagerDutyTrigger({
  envelope,
  routingKey = process.env.PAGERDUTY_ROUTING_KEY,
  auditPath,
  fetchImpl = fetch,
  timeoutMs = 10_000,
  now = () => new Date().toISOString(),
}) {
  validateRoutingKey(routingKey);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 30_000)
    throw fail("PAGERDUTY_INVALID_CONFIGURATION");
  if (typeof fetchImpl !== "function" || typeof now !== "function")
    throw fail("PAGERDUTY_INVALID_CONFIGURATION");

  const safeEnvelope = buildTriggerEnvelope(envelope);
  const dispatchAtUtc = now();
  if (!isUtc(dispatchAtUtc)) throw fail("PAGERDUTY_INVALID_CLOCK");

  // Persist the redacted attempt before any external side effect. The routing
  // key and request body are deliberately excluded from all audit records.
  audit(auditPath, {
    type: "PAGERDUTY_DISPATCH_ATTEMPT",
    incidentId: safeEnvelope.dedup_key,
    correlationId: safeEnvelope.dedup_key,
    classification: "STALE_PIPELINE",
    environment: "non-production-drill",
    dispatchAtUtc,
  });

  const requestBody = {
    ...safeEnvelope,
    routing_key: routingKey,
  };
  let response;
  try {
    response = await fetchImpl(ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(requestBody),
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    const failedAtUtc = now();
    audit(auditPath, {
      type: "PAGERDUTY_DELIVERY_FAILED",
      incidentId: safeEnvelope.dedup_key,
      correlationId: safeEnvelope.dedup_key,
      classification: "STALE_PIPELINE",
      environment: "non-production-drill",
      dispatchAtUtc,
      failedAtUtc: isUtc(failedAtUtc) ? failedAtUtc : null,
      reasonCode: "PAGERDUTY_TRANSPORT_FAILURE",
    });
    throw fail("PAGERDUTY_TRANSPORT_FAILURE");
  }

  if (response.status !== 202) {
    const failedAtUtc = now();
    audit(auditPath, {
      type: "PAGERDUTY_DELIVERY_FAILED",
      incidentId: safeEnvelope.dedup_key,
      correlationId: safeEnvelope.dedup_key,
      classification: "STALE_PIPELINE",
      environment: "non-production-drill",
      dispatchAtUtc,
      failedAtUtc: isUtc(failedAtUtc) ? failedAtUtc : null,
      reasonCode: "PAGERDUTY_HTTP_FAILURE",
      httpStatus: Number.isInteger(response.status) ? response.status : null,
    });
    throw fail("PAGERDUTY_HTTP_FAILURE");
  }

  let providerResponse;
  try {
    providerResponse = await response.json();
  } catch {
    providerResponse = null;
  }
  if (
    !providerResponse ||
    providerResponse.status !== "success" ||
    providerResponse.message !== "Event processed" ||
    providerResponse.dedup_key !== safeEnvelope.dedup_key
  ) {
    const failedAtUtc = now();
    audit(auditPath, {
      type: "PAGERDUTY_DELIVERY_FAILED",
      incidentId: safeEnvelope.dedup_key,
      correlationId: safeEnvelope.dedup_key,
      classification: "STALE_PIPELINE",
      environment: "non-production-drill",
      dispatchAtUtc,
      failedAtUtc: isUtc(failedAtUtc) ? failedAtUtc : null,
      reasonCode: "PAGERDUTY_INVALID_RESPONSE",
      httpStatus: response.status,
    });
    throw fail("PAGERDUTY_INVALID_RESPONSE");
  }

  const providerResponseReceivedAtUtc = now();
  if (!isUtc(providerResponseReceivedAtUtc)) {
    audit(auditPath, {
      type: "PAGERDUTY_DELIVERY_FAILED",
      incidentId: safeEnvelope.dedup_key,
      correlationId: safeEnvelope.dedup_key,
      classification: "STALE_PIPELINE",
      environment: "non-production-drill",
      dispatchAtUtc,
      failedAtUtc: null,
      reasonCode: "PAGERDUTY_INVALID_CLOCK",
      httpStatus: response.status,
    });
    throw fail("PAGERDUTY_INVALID_CLOCK");
  }
  audit(auditPath, {
    type: "PAGERDUTY_PROVIDER_ACCEPTED",
    incidentId: safeEnvelope.dedup_key,
    correlationId: safeEnvelope.dedup_key,
    classification: "STALE_PIPELINE",
    environment: "non-production-drill",
    dispatchAtUtc,
    providerResponseReceivedAtUtc,
    providerDedupKey: providerResponse.dedup_key,
    deliveryConfirmed: false,
  });

  return Object.freeze({
    outcome: "PROVIDER_ACCEPTED",
    providerAccepted: true,
    deliveryConfirmed: false,
    dispatchAtUtc,
    providerResponseReceivedAtUtc,
    providerDedupKey: providerResponse.dedup_key,
    providerIncidentId: null,
    providerIncidentCreatedAtUtc: null,
  });
}

/** Append a human acknowledgement only; this function has no health-state API. */
export function appendPagerDutyHumanAcknowledgement({
  auditPath,
  incidentId,
  actorRef,
  acknowledgedAtUtc,
  evidenceRef,
}) {
  if (
    !isIncidentId(incidentId) ||
    !isId(actorRef) ||
    !isId(evidenceRef) ||
    !isUtc(acknowledgedAtUtc)
  )
    throw fail("PAGERDUTY_ACK_INVALID");
  let hasAcceptedTrigger;
  try {
    hasAcceptedTrigger = readFileSync(auditPath, "utf8")
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line))
      .some(
        (entry) =>
          entry.type === "PAGERDUTY_PROVIDER_ACCEPTED" &&
          entry.incidentId === incidentId &&
          entry.correlationId === incidentId &&
          entry.deliveryConfirmed === false,
      );
  } catch {
    throw fail("PAGERDUTY_ACK_AUDIT_UNAVAILABLE");
  }
  if (!hasAcceptedTrigger) throw fail("PAGERDUTY_ACK_INCIDENT_NOT_ACCEPTED");
  const record = {
    type: "PAGERDUTY_HUMAN_ACKNOWLEDGED",
    incidentId,
    correlationId: incidentId,
    actorRef,
    acknowledgedAtUtc,
    evidenceRef,
    healthCleared: false,
  };
  audit(auditPath, record);
  return Object.freeze(record);
}
