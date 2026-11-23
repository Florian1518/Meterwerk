import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createServer, request } from "node:http";
import net from "node:net";
import tls from "node:tls";
import dns from "node:dns";
import dgram from "node:dgram";
import {
  OnCallDrill,
  PHASES,
  STATUS,
  validateLocalEvidence,
  checkPreconditions,
} from "../scripts/oncall-drill.mjs";
import {
  createLocalProvider,
  loopbackFetch,
} from "../scripts/oncall-local-provider.mjs";
import { createSyntheticReceiver } from "../scripts/synthetic-webhook-receiver.mjs";
import { createNotification } from "../scripts/wal-watchdog.mjs";
import { networkGuardStats } from "../scripts/oncall-network-guard.mjs";

function fixture(t, overrides = {}, providerOverrides = {}) {
  const directory = mkdtempSync(join(tmpdir(), "meterwerk-oncall-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  let time = Date.parse("2026-11-13T10:00:00.000Z");
  const now = () => new Date(time).toISOString();
  const calls = [];
  const receipts = {};
  const provider = {
    id: "local-http",
    scope: "loopback",
    capabilities: {
      trigger: true,
      receipt: true,
      acknowledge: false,
      resolve: true,
      resolveReceipt: true,
    },
    async trigger(payload) {
      calls.push("trigger");
      receipts.trigger = receipt(payload);
    },
    async resolve(payload) {
      calls.push("resolve");
      receipts.resolve = receipt(payload);
    },
    async getReceipt() {
      return receipts.trigger;
    },
    async getResolveReceipt() {
      return receipts.resolve;
    },
    ...providerOverrides,
  };
  function receipt(p) {
    return {
      accepted: true,
      correlationId: p.correlationId,
      incidentKey: p.incidentKey,
      eventAction: p.eventAction,
      receivedAt: now(),
      providerIncidentRef: p.incidentKey,
      incidentCount: 1,
      evidenceType: "local_provider_receipt",
    };
  }
  const config = {
    drillId: "test-run",
    correlationKey: "drill:test-run",
    localValidation: true,
    ...overrides,
  };
  const auditPath = join(directory, "audit.jsonl");
  const runner = new OnCallDrill(config, { provider, auditPath, now });
  const ack = () => ({
    correlationKey: config.correlationKey,
    kind: "synthetic_human_ack",
    actorRef: "test-operator",
    evidenceRef: "local:test-ack",
    receiptConfirmed: true,
    receiptAtUtc: now(),
    acknowledgedAtUtc: now(),
  });
  return {
    runner,
    calls,
    provider,
    config,
    directory,
    auditPath,
    receipts,
    ack,
    now,
    advance: (ms) => {
      time += ms;
    },
  };
}
async function delivered(f) {
  await f.runner.precheck();
  await f.runner.trigger();
  await f.runner.deliveryReceipt();
}
async function acknowledged(f) {
  await delivered(f);
  await f.runner.humanAck(f.ack());
}
async function completed(f) {
  await acknowledged(f);
  await f.runner.resolve(f.config.correlationKey);
  await f.runner.resolveReceipt();
  return f.runner.finalize();
}
async function receiver(t) {
  const dir = mkdtempSync(join(tmpdir(), "meterwerk-oncall-receiver-"));
  const output = join(dir, "receiver.jsonl");
  const server = createSyntheticReceiver({ output });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    url: `http://127.0.0.1:${server.address().port}/alerts`,
    output,
    dir,
  };
}
const payload = (key, action = "trigger") =>
  createNotification({
    timestamp: new Date().toISOString(),
    classification: "STALE_PIPELINE",
    context: "TEST/DRILL",
    correlationId: key,
    eventAction: action,
  });
const post = (url, body) =>
  loopbackFetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

test("complete HTTP trigger/readback/synthetic ACK/resolve/readback chain uses one incident and existing audit", async (t) => {
  const r = await receiver(t);
  const provider = createLocalProvider(r.url);
  assert.equal(provider.capabilities.acknowledge, false);
  assert.equal(provider.acknowledge, undefined);
  const run = new OnCallDrill(
    {
      drillId: "http-run",
      correlationKey: "drill:http-run",
      localValidation: true,
    },
    { provider, auditPath: join(r.dir, "audit.jsonl") },
  );
  await run.precheck();
  await run.trigger();
  await run.deliveryReceipt();
  assert.equal(
    run.evidence.humanEvents.length,
    0,
    "provider receipt never implies human ACK",
  );
  const now = new Date().toISOString();
  await run.humanAck({
    correlationKey: "drill:http-run",
    kind: "synthetic_human_ack",
    receiptConfirmed: true,
    actorRef: "test-operator",
    evidenceRef: "local:ack",
    receiptAtUtc: now,
    acknowledgedAtUtc: now,
  });
  await run.resolve("drill:http-run");
  await run.resolveReceipt();
  const evidence = await run.finalize();
  assert.equal(validateLocalEvidence(evidence), true);
  assert.equal(evidence.result, "PASS");
  assert.deepEqual(
    evidence.phases.map((e) => e.phase),
    PHASES,
  );
  assert.equal(run.phase, "COMPLETED");
  assert.equal(evidence.resolve.additionalIncidentCount, 0);
  assert.equal(evidence.resolve.sameIncidentVerified, true);
  assert.equal(
    evidence.resolve.triggerProviderIncidentRef,
    evidence.resolve.resolveProviderIncidentRef,
  );
  assert.deepEqual(evidence.operationalStatuses, STATUS);
  assert.equal(evidence.real, false);
  const logs = readFileSync(r.output, "utf8")
    .trim()
    .split("\n")
    .map(JSON.parse);
  assert.deepEqual(
    logs.map((l) => l.eventAction),
    ["trigger", "resolve"],
  );
  assert.ok(logs.every((l) => l.incidentKey === "drill:http-run"));
  const audit = readFileSync(join(r.dir, "audit.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map(JSON.parse);
  assert.equal(audit.filter((e) => e.type === "DRILL_PHASE_STARTED").length, 7);
  assert.equal(
    audit.filter((e) => e.type === "DRILL_DISPATCH_ATTEMPT").length,
    2,
  );
  assert.equal(
    audit.filter((e) => e.type === "DRILL_PROVIDER_RECEIPT").length,
    2,
  );
});

test("default dry run prechecks only and cannot dispatch", async (t) => {
  const f = fixture(t, { localValidation: false });
  await f.runner.precheck();
  assert.equal(f.runner.evidence.mode, "DRY_RUN");
  assert.equal(f.runner.evidence.result, "NOT_EXECUTED");
  await assert.rejects(f.runner.trigger(), /INVALID_CONFIGURATION/);
  assert.deepEqual(f.calls, []);
});
test("provider not configured fails before dispatch", async (t) => {
  const f = fixture(t);
  const r = new OnCallDrill(f.config, {
    auditPath: join(f.directory, "missing.jsonl"),
  });
  await assert.rejects(r.precheck(), /PROVIDER_UNCONFIGURED/);
  assert.equal(r.evidence.result, "FAIL");
});
for (const missing of [
  "provider",
  "channelRef",
  "recipientRef",
  "sendApprovalRef",
  "liveDrill",
]) {
  test(`live mode fails closed when ${missing} is missing`, async (t) => {
    const approval = {
      provider: "local-http",
      channelRef: "test-channel",
      recipientRef: "test-recipient",
      sendApprovalRef: "test-approval",
    };
    if (missing !== "liveDrill") delete approval[missing];
    const f = fixture(t, {
      mode: "LIVE",
      liveDrill: missing !== "liveDrill",
      approval,
    });
    await assert.rejects(f.runner.precheck(), /LIVE_APPROVAL_REQUIRED/);
    assert.deepEqual(f.calls, []);
  });
}
test("even complete live gate declarations cannot enable an unimplemented external binding", async (t) => {
  const f = fixture(t, {
    mode: "LIVE",
    liveDrill: true,
    approval: {
      provider: "local-http",
      channelRef: "test-channel",
      recipientRef: "test-recipient",
      sendApprovalRef: "test-approval",
    },
  });
  await assert.rejects(f.runner.precheck(), /LIVE_PROVIDER_NOT_IMPLEMENTED/);
  assert.deepEqual(f.calls, []);
});
for (const [config, code] of [
  [{ correlationKey: undefined }, "INVALID_CORRELATION_KEY"],
  [{ correlationKey: "bad key" }, "INVALID_CORRELATION_KEY"],
  [{ severity: "warning" }, "INVALID_SEVERITY"],
  [{ priority: "normal" }, "INVALID_SEVERITY"],
  [{ environment: "production" }, "INVALID_CONFIGURATION"],
  [{ timeoutMs: 0 }, "INVALID_CONFIGURATION"],
  [{ ackDeadlineMs: -1 }, "INVALID_CONFIGURATION"],
  [{ mode: "live" }, "INVALID_MODE"],
])
  test(`invalid configuration ${JSON.stringify(config)} is rejected`, async (t) => {
    const f = fixture(t, config);
    await assert.rejects(f.runner.precheck(), new RegExp(code));
    assert.deepEqual(f.calls, []);
  });
test("provider capabilities are explicit and incomplete providers are rejected", async (t) => {
  const f = fixture(t, {}, { capabilities: { trigger: true } });
  await assert.rejects(f.runner.precheck(), /PROVIDER_CAPABILITY_MISSING/);
});
test("external scope rejected even in dry run", async (t) => {
  const f = fixture(t, {}, { scope: "external" });
  await assert.rejects(f.runner.precheck(), /LOCAL_PROVIDER_REQUIRED/);
});
test("trigger error stays failed, is redacted and never retries", async (t) => {
  const f = fixture(
    t,
    {},
    {
      trigger: async () => {
        throw new Error("test-private-error-do-not-copy");
      },
    },
  );
  await f.runner.precheck();
  await assert.rejects(f.runner.trigger(), /TRIGGER_FAILED/);
  await assert.rejects(f.runner.trigger(), /INVALID_TRANSITION/);
  assert.equal(f.runner.evidence.dispatchEvents.length, 1);
  assert.equal(f.runner.evidence.result, "FAIL");
  assert.doesNotMatch(
    JSON.stringify(f.runner.evidence) + readFileSync(f.auditPath, "utf8"),
    /test-private-error-do-not-copy/,
  );
});
test("timeout aborts pending provider operation; uncertain delivery cannot be retried", async (t) => {
  let signal;
  const f = fixture(
    t,
    { timeoutMs: 10 },
    {
      trigger: async (_, options) => {
        signal = options.signal;
        return new Promise(() => {});
      },
    },
  );
  await f.runner.precheck();
  await assert.rejects(f.runner.trigger(), /TIMEOUT_UNKNOWN/);
  assert.equal(signal.aborted, true);
  assert.equal(f.runner.evidence.dispatchEvents[0].outcome, "TIMEOUT_UNKNOWN");
  await assert.rejects(f.runner.trigger(), /INVALID_TRANSITION/);
});
test("no receipt cannot become delivery evidence", async (t) => {
  const f = fixture(t, {}, { getReceipt: async () => null });
  await f.runner.precheck();
  await f.runner.trigger();
  await assert.rejects(f.runner.deliveryReceipt(), /RECEIPT_MISSING/);
  assert.equal(f.runner.evidence.humanEvents.length, 0);
});
test("readback timeout fails closed", async (t) => {
  const f = fixture(
    t,
    { timeoutMs: 10 },
    { getReceipt: async () => new Promise(() => {}) },
  );
  await f.runner.precheck();
  await f.runner.trigger();
  await assert.rejects(f.runner.deliveryReceipt(), /TIMEOUT_UNKNOWN/);
});
for (const [field, value, code] of [
  ["correlationId", "drill:wrong", "CORRELATION_MISMATCH"],
  ["providerIncidentRef", null, "RECEIPT_INVALID"],
  ["eventAction", "resolve", "RECEIPT_INVALID"],
  ["receivedAt", "invalid", "RECEIPT_INVALID"],
  ["incidentCount", 2, "RECEIPT_INVALID"],
  ["evidenceType", "human operational validation", "RECEIPT_INVALID"],
]) {
  test(`receipt ${field} mismatch fails`, async (t) => {
    const f = fixture(t);
    await f.runner.precheck();
    await f.runner.trigger();
    f.receipts.trigger[field] = value;
    await assert.rejects(f.runner.deliveryReceipt(), new RegExp(code));
  });
}
test("resolve without trigger and skipped phases cannot send", async (t) => {
  const f = fixture(t);
  await assert.rejects(
    f.runner.resolve(f.config.correlationKey),
    /INVALID_TRANSITION/,
  );
  assert.deepEqual(f.calls, []);
});
test("resolve with wrong key fails before provider", async (t) => {
  const f = fixture(t);
  await acknowledged(f);
  await assert.rejects(f.runner.resolve("drill:wrong"), /CORRELATION_MISMATCH/);
  assert.deepEqual(f.calls, ["trigger"]);
});
test("duplicate runner trigger does not send twice", async (t) => {
  const f = fixture(t);
  await f.runner.precheck();
  await f.runner.trigger();
  await assert.rejects(f.runner.trigger(), /INVALID_TRANSITION/);
  assert.deepEqual(f.calls, ["trigger"]);
});
test("duplicate runner resolve does not send twice", async (t) => {
  const f = fixture(t);
  await acknowledged(f);
  await f.runner.resolve(f.config.correlationKey);
  await assert.rejects(
    f.runner.resolve(f.config.correlationKey),
    /INVALID_TRANSITION/,
  );
  assert.deepEqual(f.calls, ["trigger", "resolve"]);
});
test("concurrent trigger is rejected before a second dispatch", async (t) => {
  const f = fixture(t);
  await f.runner.precheck();
  const first = f.runner.trigger();
  await assert.rejects(f.runner.trigger(), /INVALID_TRANSITION/);
  await first;
  assert.deepEqual(f.calls, ["trigger"]);
});
test("missing human ACK cannot advance to resolve", async (t) => {
  const f = fixture(t);
  await delivered(f);
  await assert.rejects(f.runner.humanAck(), /HUMAN_ACK_MISSING/);
  await assert.rejects(
    f.runner.resolve(f.config.correlationKey),
    /INVALID_TRANSITION/,
  );
});
for (const change of [
  { kind: "real_human_ack" },
  { kind: "provider_receipt" },
  { receiptConfirmed: false },
  { actorRef: "" },
  { acknowledgedAtUtc: "2026-11-13T09:00:00.000Z" },
  { diagnosisAtUtc: "invalid" },
]) {
  test(`human ACK rejects invalid observation ${JSON.stringify(change)}`, async (t) => {
    const f = fixture(t);
    await delivered(f);
    await assert.rejects(
      f.runner.humanAck({ ...f.ack(), ...change }),
      /HUMAN_ACK_INVALID/,
    );
  });
}
test("wrong ACK correlation is rejected", async (t) => {
  const f = fixture(t);
  await delivered(f);
  await assert.rejects(
    f.runner.humanAck({ ...f.ack(), correlationKey: "drill:wrong" }),
    /CORRELATION_MISMATCH/,
  );
});
test("late ACK is rejected without recording human evidence", async (t) => {
  const f = fixture(t, { ackDeadlineMs: 100 });
  await delivered(f);
  f.advance(101);
  await assert.rejects(f.runner.humanAck(f.ack()), /HUMAN_ACK_LATE/);
  assert.equal(f.runner.evidence.humanEvents.length, 0);
  assert.equal(f.runner.evidence.result, "NOT_EXECUTED");
  assert.equal(f.runner.phase, "HUMAN_ACK");
  assert.doesNotMatch(readFileSync(f.auditPath, "utf8"), /DRILL_HUMAN_ACK/);
});
test("controlled operator step records optional diagnosis and response separately", async (t) => {
  const f = fixture(t);
  await delivered(f);
  await f.runner.humanAck({
    ...f.ack(),
    diagnosisAtUtc: f.now(),
    responseAtUtc: f.now(),
  });
  assert.deepEqual(
    f.runner.evidence.humanEvents.map((e) => e.event),
    ["SEEN", "ACK", "DIAGNOSIS", "REPAIR_START"],
  );
  assert.ok(
    f.runner.evidence.humanEvents.every(
      (e) => e.ackKind === "synthetic_human_ack",
    ),
  );
});
test("resolve failure and missing resolve receipt remain failed", async (t) => {
  const f = fixture(
    t,
    {},
    {
      resolve: async () => {
        throw new Error("private-test-error");
      },
    },
  );
  await acknowledged(f);
  await assert.rejects(
    f.runner.resolve(f.config.correlationKey),
    /RESOLVE_FAILED/,
  );
});
test("resolve receipt must match original incident", async (t) => {
  const f = fixture(t);
  await acknowledged(f);
  await f.runner.resolve(f.config.correlationKey);
  f.receipts.resolve.providerIncidentRef = "new-incident";
  await assert.rejects(f.runner.resolveReceipt(), /CORRELATION_MISMATCH/);
});
test("provider-native incident ID is separate from correlation key and remains stable", async (t) => {
  const f = fixture(t, {}, { id: "local-provider-contract-fixture" });
  await f.runner.precheck();
  await f.runner.trigger();
  f.receipts.trigger.providerIncidentRef = "provider-incident-123";
  await f.runner.deliveryReceipt();
  await f.runner.humanAck(f.ack());
  await f.runner.resolve(f.config.correlationKey);
  f.receipts.resolve.providerIncidentRef = "provider-incident-123";
  await f.runner.resolveReceipt();
  const evidence = await f.runner.finalize();
  assert.equal(evidence.correlationId, "drill:test-run");
  assert.equal(
    evidence.resolve.resolveProviderIncidentRef,
    "provider-incident-123",
  );
  assert.equal(validateLocalEvidence(evidence), true);
});
test("missing resolve receipt fails", async (t) => {
  const f = fixture(t, {}, { getResolveReceipt: async () => null });
  await acknowledged(f);
  await f.runner.resolve(f.config.correlationKey);
  await assert.rejects(f.runner.resolveReceipt(), /RECEIPT_MISSING/);
});
test("incomplete evidence and synthetic-to-real relabeling cannot pass validation", async (t) => {
  const f = fixture(t);
  const evidence = await completed(f);
  for (const mutate of [
    (e) => {
      e.timestamps.deliveryAtUtc = null;
    },
    (e) => {
      e.synthetic = false;
    },
    (e) => {
      e.humanEvents = [];
    },
    (e) => {
      e.phases.pop();
    },
    (e) => {
      e.resolve.additionalIncidentCount = 1;
    },
    (e) => {
      e.operationalStatuses.human = "PASSED";
    },
    (e) => {
      e.dispatchEvents[0].correlationId = "wrong";
    },
    (e) => {
      e.dispatchEvents[0].severity = "info";
    },
    (e) => {
      e.receiptEvents[1].verified = false;
    },
    (e) => {
      e.humanEvents[1].occurredAtUtc = "2026-11-13T12:00:00.000Z";
    },
    (e) => {
      e.timestamps = null;
    },
  ]) {
    const copy = structuredClone(evidence);
    mutate(copy);
    assert.throws(() => validateLocalEvidence(copy), /EVIDENCE_INCOMPLETE/);
  }
});
test("failed audit write blocks dispatch before provider invocation", async (t) => {
  const f = fixture(t);
  await f.runner.precheck();
  rmSync(f.directory, { recursive: true, force: true });
  // A file at the former directory prevents appendAudit from recreating it.
  const { writeFileSync } = await import("node:fs");
  writeFileSync(f.directory, "local-test");
  await assert.rejects(f.runner.trigger(), /AUDIT_UNAVAILABLE/);
  assert.deepEqual(f.calls, []);
});
test("early finalization is a failed transition", async (t) => {
  const f = fixture(t);
  await delivered(f);
  await assert.rejects(f.runner.finalize(), /INVALID_TRANSITION/);
});
test("actual HTTP timeout is bounded and cannot report accepted delivery", async (t) => {
  const server = createServer(() => {});
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  const f = fixture(t, { timeoutMs: 20 });
  const runner = new OnCallDrill(
    { ...f.config, timeoutMs: 20 },
    {
      provider: createLocalProvider(
        `http://127.0.0.1:${server.address().port}/alerts`,
      ),
      auditPath: join(f.directory, "http-timeout.jsonl"),
    },
  );
  await runner.precheck();
  await assert.rejects(runner.trigger(), /TIMEOUT_UNKNOWN/);
  assert.equal(runner.evidence.dispatchEvents[0].outcome, "TIMEOUT_UNKNOWN");
});
test("evidence snapshots cannot mutate runner state and template remains unexecuted", async (t) => {
  const f = fixture(t);
  const e = f.runner.evidence;
  e.real = true;
  assert.equal(f.runner.evidence.real, false);
  const template = JSON.parse(
    readFileSync(
      "docs/operations-acceptance/human-on-call-evidence-template.json",
      "utf8",
    ),
  );
  assert.equal(template.executionStatus, "NOT_EXECUTED");
  assert.equal(template.result, "BLOCKED");
});
test("audit path reuse and unavailable audit fail closed", (t) => {
  const f = fixture(t);
  assert.throws(
    () =>
      new OnCallDrill(f.config, {
        provider: f.provider,
        auditPath: f.auditPath,
      }),
    /AUDIT_UNAVAILABLE/,
  );
  assert.throws(
    () => new OnCallDrill(f.config, { provider: f.provider }),
    /AUDIT_UNAVAILABLE/,
  );
});
test("receiver rejects severity errors, missing keys, orphan resolve and duplicates", async (t) => {
  const { url, output } = await receiver(t);
  assert.equal(
    (await post(url, { ...payload("drill:a"), severity: "info" })).status,
    400,
  );
  assert.equal(
    (await post(url, { ...payload("drill:a"), correlationId: undefined }))
      .status,
    400,
  );
  assert.equal((await post(url, payload("drill:a", "resolve"))).status, 409);
  assert.equal((await post(url, payload("drill:a"))).status, 202);
  assert.equal((await post(url, payload("drill:a"))).status, 409);
  assert.equal((await post(url, payload("drill:b", "resolve"))).status, 409);
  assert.equal((await post(url, payload("drill:a", "resolve"))).status, 202);
  assert.equal((await post(url, payload("drill:a", "resolve"))).status, 409);
  assert.equal(readFileSync(output, "utf8").trim().split("\n").length, 2);
});
test("local provider rejects nonlocal endpoints, DNS aliases, credentials and wrong paths", () => {
  for (const url of [
    "https://example.invalid/alerts",
    "http://localhost:123/alerts",
    "http://192.0.2.1:123/alerts",
    "http://127.0.0.1:123/wrong",
    "http://user:password@127.0.0.1:123/alerts",
    "http://127.0.0.1:123/alerts?next=external",
  ]) {
    assert.throws(() => createLocalProvider(url), /LOCAL_ENDPOINT_REQUIRED/);
  }
});
test("local HTTP redirect is not followed", async (t) => {
  const server = createServer((_, response) =>
    response
      .writeHead(302, { location: "https://example.invalid/alerts" })
      .end(),
  );
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  const provider = createLocalProvider(
    `http://127.0.0.1:${server.address().port}/alerts`,
  );
  await assert.rejects(
    provider.trigger(payload("drill:redirect"), {
      signal: AbortSignal.timeout(1000),
    }),
    /NOTIFICATION_DELIVERY_FAILED/,
  );
});
test("active network guard blocks HTTP, HTTPS, TCP, TLS, DNS, UDP before egress", async () => {
  const before = networkGuardStats();
  for (const attempt of [
    () => request("http://192.0.2.1/"),
    () => net.connect(443, "192.0.2.1"),
    () => tls.connect(443, "example.invalid"),
    () => dns.lookup("example.invalid", () => {}),
    () => dns.resolve4("example.invalid", () => {}),
    () => dgram.createSocket("udp4"),
    () => fetch("https://example.invalid/"),
  ])
    assert.throws(attempt, /OFFLINE_NETWORK_BLOCKED/);
  await assert.rejects(
    dns.promises.lookup("example.invalid"),
    /OFFLINE_NETWORK_BLOCKED/,
  );
  assert.equal(
    networkGuardStats().blockedConnections - before.blockedConnections,
    8,
  );
});
test("CLI default ignores live environment and refuses all live/config arguments", () => {
  for (const args of [
    [],
    ["--live"],
    ["--validate-local", "--live"],
    ["--endpoint=http://example.invalid"],
  ]) {
    const result = spawnSync(
      process.execPath,
      ["scripts/oncall-drill-cli.mjs", ...args],
      {
        encoding: "utf8",
        env: { ...process.env, DRILL_MODE: "LIVE", LIVE_DRILL: "true" },
        timeout: 5000,
      },
    );
    assert.match(result.stdout, /DRILL MODE: DRY_RUN/);
    assert.doesNotMatch(result.stdout, /LOCALLY VALIDATED/);
    assert.equal(result.status, args.length ? 1 : 0);
    if (!args.length) assert.match(result.stdout, /NOT_EXECUTED/);
  }
});
test("preconditions do not execute provider code", () => {
  assert.throws(
    () => checkPreconditions({ mode: "LIVE" }, { id: "unconfigured" }),
    /LIVE_APPROVAL_REQUIRED/,
  );
});

test("persisted evidence failure during ACK validation remains terminal", async (t) => {
  const f = fixture(
    t,
    {},
    {
      validatePrimaryAck() {
        throw new Error("STATE_EVIDENCE_INVALID");
      },
    },
  );
  await delivered(f);
  await assert.rejects(f.runner.humanAck(f.ack()), /STATE_EVIDENCE_INVALID/);
  assert.equal(f.runner.evidence.executionStatus, "ABORTED");
  assert.equal(f.runner.evidence.result, "FAIL");
  assert.equal(f.runner.evidence.humanEvents.length, 0);
  await assert.rejects(f.runner.humanAck(f.ack()), /INVALID_TRANSITION/);
});
