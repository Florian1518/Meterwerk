import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  appendPagerDutyProbeAudit,
  appendPagerDutyHumanAcknowledgement,
  buildTriggerEnvelope,
  dispatchPagerDutyTrigger,
} from "../scripts/pagerduty-events-v2.mjs";
import { runProviderProbe } from "../scripts/pagerduty-provider-probe.mjs";
import { readFileSync as readText } from "node:fs";

// Offline adapter contract tests only: mocked HTTP, no provider credentials and
// no PagerDuty network request. Real-provider validation is optional.
const routingKey = "a".repeat(32);
const incidentId = "drill:stale-pipeline:fixture-001";
const envelope = {
  incidentId,
  correlationId: incidentId,
  environment: "non-production-drill",
  classification: "STALE_PIPELINE",
  incidentAtUtc: "2026-11-12T10:00:00.000Z",
  detectedAtUtc: "2026-11-12T10:15:01.000Z",
  diagnosticContext: {
    lastHeartbeatAtUtc: "2026-11-12T10:00:00.000Z",
    observedAgeMs: 901_000,
    thresholdMs: 900_000,
    sourceId: "isolated-heartbeat-01",
    runbookId: "DRILL-STALE-PIPELINE",
  },
};

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "meterwerk-pagerduty-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return join(directory, "audit.jsonl");
}

function response(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function args(auditPath, overrides = {}) {
  return {
    envelope,
    routingKey,
    auditPath,
    now: () => "2026-11-12T10:16:00.000Z",
    ...overrides,
  };
}

test("builds an allowlisted redacted trigger without a routing key", () => {
  const event = buildTriggerEnvelope(envelope);
  assert.equal(event.event_action, "trigger");
  assert.equal(event.dedup_key, incidentId);
  assert.equal(event.payload.timestamp, envelope.incidentAtUtc);
  assert.equal(
    event.payload.custom_details.environment,
    "non-production-drill",
  );
  assert.equal(event.payload.custom_details.classification, "STALE_PIPELINE");
  assert.equal(event.payload.custom_details.correlationId, incidentId);
  assert.equal(JSON.stringify(event).includes(routingKey), false);
  assert.equal(JSON.stringify(event).includes("customerId"), false);
});

test("rejects unknown fields and unsafe context before any request", async (t) => {
  const auditPath = fixture(t);
  for (const invalid of [
    {
      value: {
        ...envelope,
        diagnosticContext: {
          ...envelope.diagnosticContext,
          customerId: "synthetic",
        },
      },
      code: "PAGERDUTY_UNSAFE_DIAGNOSTIC_FIELD",
    },
    {
      value: {
        ...envelope,
        diagnosticContext: {
          ...envelope.diagnosticContext,
          apiKey: routingKey,
        },
      },
      code: "PAGERDUTY_UNSAFE_DIAGNOSTIC_FIELD",
    },
    {
      value: { ...envelope, classification: "OTHER" },
      code: "PAGERDUTY_INVALID_ENVELOPE",
    },
    {
      value: { ...envelope, environment: "production" },
      code: "PAGERDUTY_INVALID_ENVELOPE",
    },
    {
      value: { ...envelope, correlationId: "different" },
      code: "PAGERDUTY_INVALID_ENVELOPE",
    },
    {
      value: {
        ...envelope,
        incidentId: "customer-acme-123",
        correlationId: "customer-acme-123",
      },
      code: "PAGERDUTY_INVALID_ENVELOPE",
    },
    {
      value: {
        ...envelope,
        diagnosticContext: {
          ...envelope.diagnosticContext,
          sourceId: "customer-acme-123",
        },
      },
      code: "PAGERDUTY_INVALID_ENVELOPE",
    },
  ]) {
    assert.throws(() => buildTriggerEnvelope(invalid.value), {
      code: invalid.code,
    });
  }
  let called = false;
  await assert.rejects(
    dispatchPagerDutyTrigger(
      args(auditPath, {
        envelope: {
          ...envelope,
          diagnosticContext: {
            ...envelope.diagnosticContext,
            secret: routingKey,
          },
        },
        fetchImpl: async () => {
          called = true;
        },
      }),
    ),
    { code: "PAGERDUTY_UNSAFE_DIAGNOSTIC_FIELD" },
  );
  assert.equal(called, false);
  assert.equal(existsSync(auditPath), false);
});

test("missing and malformed credentials fail closed without network or secret leakage", async (t) => {
  const auditPath = fixture(t);
  let called = false;
  await assert.rejects(
    dispatchPagerDutyTrigger(
      args(auditPath, {
        routingKey: "",
        fetchImpl: async () => {
          called = true;
        },
      }),
    ),
    { code: "PAGERDUTY_CREDENTIAL_MISSING" },
  );
  await assert.rejects(
    dispatchPagerDutyTrigger(
      args(auditPath, {
        routingKey: "not-a-key",
        fetchImpl: async () => {
          called = true;
        },
      }),
    ),
    { code: "PAGERDUTY_CREDENTIAL_INVALID" },
  );
  assert.equal(called, false);
  assert.equal(existsSync(auditPath), false);
});

test("records provider acceptance but never claims external delivery", async (t) => {
  const auditPath = fixture(t);
  let requested;
  const result = await dispatchPagerDutyTrigger(
    args(auditPath, {
      fetchImpl: async (url, init) => {
        requested = { url, init, body: JSON.parse(init.body) };
        return response(202, {
          status: "success",
          message: "Event processed",
          dedup_key: incidentId,
        });
      },
    }),
  );
  assert.equal(requested.url, "https://events.pagerduty.com/v2/enqueue");
  assert.equal(requested.body.routing_key, routingKey);
  assert.equal(requested.body.event_action, "trigger");
  assert.equal(requested.init.redirect, "error");
  assert.equal(result.outcome, "PROVIDER_ACCEPTED");
  assert.equal(result.providerAccepted, true);
  assert.equal(result.deliveryConfirmed, false);
  assert.equal(result.providerIncidentId, null);
  assert.equal(result.providerIncidentCreatedAtUtc, null);
  const audit = readFileSync(auditPath, "utf8");
  assert.equal(audit.includes(routingKey), false);
  assert.match(audit, /PAGERDUTY_DISPATCH_ATTEMPT/);
  assert.match(audit, /PAGERDUTY_PROVIDER_ACCEPTED/);
  assert.match(audit, /"deliveryConfirmed":false/);
});

test("HTTP failures are generic, audited, and never reported as accepted", async (t) => {
  const auditPath = fixture(t);
  await assert.rejects(
    dispatchPagerDutyTrigger(
      args(auditPath, {
        fetchImpl: async () => response(429, { error: routingKey }),
      }),
    ),
    (error) =>
      error.code === "PAGERDUTY_HTTP_FAILURE" &&
      !error.message.includes(routingKey),
  );
  const audit = readFileSync(auditPath, "utf8");
  assert.equal(audit.includes(routingKey), false);
  assert.match(audit, /PAGERDUTY_DELIVERY_FAILED/);
  assert.match(audit, /PAGERDUTY_HTTP_FAILURE/);
  assert.doesNotMatch(audit, /PAGERDUTY_PROVIDER_ACCEPTED/);
});

test("transport timeout/network failures are generic and fail closed", async (t) => {
  const auditPath = fixture(t);
  let timeoutSignal;
  await assert.rejects(
    dispatchPagerDutyTrigger(
      args(auditPath, {
        fetchImpl: async (_url, init) => {
          timeoutSignal = init.signal;
          await new Promise((_resolve, reject) => {
            init.signal.addEventListener(
              "abort",
              () => reject(new Error(`timeout leaked ${routingKey}`)),
              { once: true },
            );
          });
        },
        timeoutMs: 5,
      }),
    ),
    (error) =>
      error.code === "PAGERDUTY_TRANSPORT_FAILURE" &&
      !error.message.includes(routingKey),
  );
  assert.equal(timeoutSignal.aborted, true);
  const audit = readFileSync(auditPath, "utf8");
  assert.equal(audit.includes(routingKey), false);
  assert.match(audit, /PAGERDUTY_TRANSPORT_FAILURE/);
  assert.doesNotMatch(audit, /PAGERDUTY_PROVIDER_ACCEPTED/);
});

test("invalid or mismatched provider response fails closed", async (t) => {
  for (const body of [
    { status: "error", message: routingKey, dedup_key: incidentId },
    {
      status: "success",
      message: "Event processed",
      dedup_key: "wrong-incident",
    },
  ]) {
    const auditPath = fixture(t);
    await assert.rejects(
      dispatchPagerDutyTrigger(
        args(auditPath, { fetchImpl: async () => response(202, body) }),
      ),
      (error) =>
        error.code === "PAGERDUTY_INVALID_RESPONSE" &&
        !error.message.includes(routingKey),
    );
    const audit = readFileSync(auditPath, "utf8");
    assert.equal(audit.includes(routingKey), false);
    assert.match(audit, /PAGERDUTY_INVALID_RESPONSE/);
    assert.doesNotMatch(audit, /PAGERDUTY_PROVIDER_ACCEPTED/);
  }
  const auditPath = fixture(t);
  await assert.rejects(
    dispatchPagerDutyTrigger(
      args(auditPath, {
        fetchImpl: async () => new Response("not-json", { status: 202 }),
      }),
    ),
    { code: "PAGERDUTY_INVALID_RESPONSE" },
  );
});

test("audit failure blocks dispatch and acknowledgement only appends without health mutation", async (t) => {
  let called = false;
  await assert.rejects(
    dispatchPagerDutyTrigger(
      args("", {
        fetchImpl: async () => {
          called = true;
        },
      }),
    ),
    { code: "PAGERDUTY_AUDIT_UNAVAILABLE" },
  );
  assert.equal(called, false);

  const auditPath = fixture(t);
  await dispatchPagerDutyTrigger(
    args(auditPath, {
      fetchImpl: async () =>
        response(202, {
          status: "success",
          message: "Event processed",
          dedup_key: incidentId,
        }),
    }),
  );
  const beforeAck = readFileSync(auditPath, "utf8");
  const record = appendPagerDutyHumanAcknowledgement({
    auditPath,
    incidentId,
    actorRef: "Florian1518",
    acknowledgedAtUtc: "2026-11-12T10:20:00.000Z",
    evidenceRef: "pd-audit-entry-001",
  });
  assert.equal(record.type, "PAGERDUTY_HUMAN_ACKNOWLEDGED");
  assert.equal(record.healthCleared, false);
  assert.equal(Object.hasOwn(record, "health"), false);
  const afterAck = readFileSync(auditPath, "utf8");
  assert.ok(afterAck.startsWith(beforeAck));
  assert.match(afterAck, /PAGERDUTY_HUMAN_ACKNOWLEDGED/);
  assert.throws(
    () =>
      appendPagerDutyHumanAcknowledgement({
        auditPath,
        incidentId: "drill:stale-pipeline:other-incident",
        actorRef: "Florian1518",
        acknowledgedAtUtc: "2026-11-12T10:20:00.000Z",
        evidenceRef: "pd-audit-entry-001",
      }),
    { code: "PAGERDUTY_ACK_INCIDENT_NOT_ACCEPTED" },
  );
});

test("manual provider probe fails closed without a GitHub secret or explicit confirmation", async (t) => {
  const auditPath = fixture(t);
  let called = false;
  const base = {
    env: {
      GITHUB_RUN_ID: "43190000001",
      MANUAL_NON_PRODUCTION_CONFIRMATION: "true",
    },
    now: () => new Date("2026-11-12T10:00:00.000Z"),
    fetchImpl: async () => {
      called = true;
    },
    auditFile: auditPath,
  };
  await assert.rejects(runProviderProbe(base), {
    code: "PAGERDUTY_CREDENTIAL_MISSING",
  });
  assert.equal(called, false);
  const audit = readFileSync(auditPath, "utf8");
  assert.match(audit, /PAGERDUTY_PROVIDER_PROBE_STARTED/);
  assert.match(audit, /PAGERDUTY_PROVIDER_PROBE_FAILED/);
  assert.equal(audit.includes(routingKey), false);

  await assert.rejects(
    runProviderProbe({
      ...base,
      env: { ...base.env, MANUAL_NON_PRODUCTION_CONFIRMATION: "false" },
      auditFile: `${auditPath}.no-confirm`,
    }),
    { code: "PAGERDUTY_PROBE_NOT_CONFIRMED" },
  );
  assert.equal(called, false);
});

test("provider probe uses an isolated manual workflow and a 90-day safe artifact", () => {
  const workflow = readText(
    ".github/workflows/pagerduty-non-production-probe.yml",
    "utf8",
  );
  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /^\s+schedule:/m);
  assert.match(workflow, /secrets\.PAGERDUTY_ROUTING_KEY/);
  assert.match(workflow, /confirm_non_production_only/);
  assert.match(workflow, /retention-days: 90/);
  assert.doesNotMatch(workflow, /contents:\s*write/);
  assert.doesNotMatch(workflow, /schedule.*cron/i);
});

test("probe audit rejects provider keys and only writes safe metadata", (t) => {
  const auditPath = fixture(t);
  assert.throws(
    () =>
      appendPagerDutyProbeAudit(auditPath, {
        type: "PAGERDUTY_PROVIDER_PROBE_STARTED",
        runId: "43190000001",
        incidentId,
        atUtc: "2026-11-12T10:00:00.000Z",
        routingKey,
      }),
    { code: "PAGERDUTY_AUDIT_RECORD_INVALID" },
  );
  assert.equal(existsSync(auditPath), false);
});
