import assert from "node:assert/strict";
import test from "node:test";
import http from "node:http";
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  readdirSync,
  mkdirSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import {
  resendConfiguration,
  resendBinding,
  assertResendGate,
  digest,
} from "../scripts/oncall-resend-config.mjs";
import { sendResend } from "../scripts/oncall-resend-transport.mjs";
import { createResendEmailProvider } from "../scripts/oncall-resend-provider.mjs";
import { EMAIL_PLAN } from "../scripts/oncall-email-provider.mjs";
import {
  OnCallDrill,
  validateDrillEvidence,
} from "../scripts/oncall-drill.mjs";
import { RunStore } from "../scripts/oncall-run-store.mjs";
import { networkGuardStats } from "../scripts/oncall-network-guard.mjs";
import {
  ONCALL_PHASE_TIMEOUT_MS,
  RESEND_TRANSPORT_TIMEOUT_MS,
} from "../scripts/oncall-timeouts.mjs";

for (const patch of [
  { ONCALL_RESEND_API_KEY: undefined },
  { ONCALL_RESEND_API_KEY: "" },
  { ONCALL_RESEND_API_KEY: "invalid" },
  { ONCALL_RESEND_API_KEY: "re_synthetic_test\nheader" },
  { ONCALL_EMAIL_FROM: "mahsa.serajian@fesch-elektrotechnik.de" },
  { ONCALL_EMAIL_PROVIDER: "smtp" },
  { ONCALL_EMAIL_PROVIDER: "unknown" },
  { ONCALL_RESEND_ENDPOINT: "http://127.0.0.1/emails" },
  { ONCALL_EMAIL_CC: "foreign@example.invalid" },
])
  test(
    "invalid Resend configuration fails without request: " + Object.keys(patch),
    async (t) => {
      const f = fixture(t);
      Object.assign(f.env, patch);
      await assert.rejects(f.reopen().trigger(f.payload("trigger")));
      assert.equal(f.events.length, 0);
    },
  );

for (const [behavior, expected, ambiguity] of [
  [401, "AUTH_FAILED", "NONE"],
  [403, "AUTH_FAILED", "NONE"],
  [429, "RATE_LIMITED", "NONE"],
  [422, "API_REJECTED", "NONE"],
  [500, "API_SERVER_ERROR", "OPERATOR_REVIEW_REQUIRED"],
  [503, "API_SERVER_ERROR", "OPERATOR_REVIEW_REQUIRED"],
  [302, "AMBIGUOUS", "OPERATOR_REVIEW_REQUIRED"],
  [409, "AMBIGUOUS", "OPERATOR_REVIEW_REQUIRED"],
  ["drop", "CONNECTION_FAILED", "OPERATOR_REVIEW_REQUIRED"],
  ["malformed", "CONNECTION_FAILED", "OPERATOR_REVIEW_REQUIRED"],
  ["missing-id", "AMBIGUOUS", "OPERATOR_REVIEW_REQUIRED"],
  ["echo-id", "AMBIGUOUS", "OPERATOR_REVIEW_REQUIRED"],
])
  test(`API ${behavior}: sanitized durable result, no retry on reopen`, async (t) => {
    const f = fixture(t, behavior),
      p = f.payload("trigger");
    await assert.rejects(f.reopen().trigger(p), /RESEND_/);
    const event = f.reopen().emailEvidence().transportEvents[0];
    assert.equal(event.transport_result, expected);
    assert.equal(event.api_result, expected);
    assert.equal(event.ambiguity_state, ambiguity);
    assert.equal(
      event.http_status,
      typeof behavior === "number"
        ? behavior
        : behavior === "drop"
          ? null
          : 200,
    );
    await assert.rejects(f.reopen().trigger(p));
    assert.equal(f.events.length, 1);
    assert.ok(!JSON.stringify(event).includes(f.env.ONCALL_RESEND_API_KEY));
  });

test("timeout, cancellation and gate revocation never retry", async (t) => {
  const f = fixture(t, "timeout");
  const controller = new AbortController();
  const pending = f
    .reopen()
    .trigger(f.payload("trigger"), { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, /TIMEOUT_UNKNOWN/);
  assert.equal(
    f.reopen().emailEvidence().transportEvents[0].transport_result,
    "TIMEOUT",
  );
  await assert.rejects(f.reopen().trigger(f.payload("trigger")));
  assert.equal(f.events.length, 1);
  const args = {
    config: resendConfiguration(f.env),
    mail: { to: EMAIL_PLAN.primary_recipient },
    beforeRequest() {},
    request: async () => new Promise(() => {}),
    timeoutMs: 15,
  };
  const revoked = new AbortController();
  assert.equal(
    (
      await sendResend({
        ...args,
        signal: revoked.signal,
        beforeRequest() {
          revoked.abort();
        },
        request() {
          assert.fail("revoked before request");
        },
      })
    ).transport_result,
    "GATE_REVOKED",
  );
  assert.equal((await sendResend(args)).transport_result, "TIMEOUT");
  assert.equal(
    (
      await sendResend({
        ...args,
        beforeRequest() {
          throw new Error("revoked");
        },
        request() {
          assert.fail("must not request");
        },
      })
    ).transport_result,
    "GATE_REVOKED",
  );
});

test("trigger escalation resolve use same correlation, distinct idempotency keys and provider IDs", async (t) => {
  const f = fixture(t);
  const a = await f.reopen().trigger(f.payload("trigger"));
  await assert.rejects(f.reopen().trigger(f.payload("trigger")), /DUPLICATE/);
  f.payload("escalation");
  await assert.rejects(f.reopen().escalate(), /ACK_DEADLINE/);
  f.set("2026-11-16T09:05:00.000Z");
  await f.reopen().escalate();
  await assert.rejects(f.reopen().escalate(), /DUPLICATE/);
  const b = await f.reopen().resolve(f.payload("resolve"));
  await assert.rejects(f.reopen().resolve(f.payload("resolve")), /DUPLICATE/);
  assert.equal(a.correlationId, b.correlationId);
  assert.notEqual(a.provider_message_id, b.provider_message_id);
  assert.equal(f.events.length, 3);
  assert.equal(new Set(f.events.map((e) => e.idempotencyKey)).size, 3);
  assert.deepEqual(
    f.events.map((e) => e.body.to),
    [
      [EMAIL_PLAN.primary_recipient],
      [EMAIL_PLAN.backup_recipient],
      [EMAIL_PLAN.primary_recipient],
    ],
  );
  for (const e of f.events) {
    assert.equal(e.body.from, EMAIL_PLAN.email_from);
    assert.equal(
      e.body.headers["X-Meterwerk-Correlation"],
      f.state.correlation_key,
    );
    assert.match(e.body.text, /TEST \/ DRILL/);
  }
  assert.equal(f.reopen().emailEvidence().backup_independent, true);
  for (const e of f.reopen().emailEvidence().transportEvents) {
    assert.equal(e.transport_result, "RESEND_ACCEPTED");
    assert.equal(e.http_status, 200);
    assert.ok(e.provider_message_id);
  }
});

test("crash reservation remains ambiguous; concurrent calls reserve only once", async (t) => {
  const f = fixture(t);
  f.reopen();
  mkdirSync(join(f.directory, "resend", "trigger"));
  await assert.rejects(
    f.reopen().trigger(f.payload("trigger")),
    /OPERATOR_REVIEW/,
  );
  assert.equal(f.events.length, 0);
  const g = fixture(t),
    p = g.payload("trigger");
  const results = await Promise.allSettled([
    g.reopen().trigger(p),
    g.reopen().trigger(p),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(g.events.length, 1);
});

test("provider rechecks persisted approval immediately before request", async (t) => {
  const f = fixture(t);
  let reads = 0;
  const store = {
    directory: f.directory,
    loadForTransport() {
      if (++reads === 2) f.state.live_approval = null;
      return structuredClone(f.state);
    },
  };
  const provider = createResendEmailProvider({
    store,
    env: f.env,
    now: f.now,
    request: f.request,
  });
  await assert.rejects(
    provider.trigger(f.payload("trigger")),
    /RESEND_TRANSPORT_FAILED/,
  );
  assert.equal(f.events.length, 0);
  assert.equal(
    provider.emailEvidence().transportEvents[0].transport_result,
    "GATE_REVOKED",
  );
});

test("timely primary acknowledgement suppresses escalation", async (t) => {
  const f = fixture(t);
  await f.reopen().trigger(f.payload("trigger"));
  f.state.evidence.humanEvents.push({
    event: "ACK",
    ackKind: "human_ack",
    actorRef: "primary-recipient",
    occurredAtUtc: f.now(),
  });
  f.payload("escalation");
  f.set("2026-11-16T09:05:00.000Z");
  assert.equal(await f.reopen().escalate(), null);
  assert.equal(f.events.length, 1);
});

test("preflight config only: no network, rejects options, never prints key", (t) => {
  const f = fixture(t);
  for (const [patch, args, status] of [
    [{ ONCALL_EMAIL_SEND: "false" }, [], 0],
    [{}, ["--send"], 1],
    [{ ONCALL_RESEND_API_KEY: "" }, [], 1],
  ]) {
    const child = spawnSync(
      process.execPath,
      [
        "--import",
        "./scripts/oncall-network-guard.mjs",
        "scripts/oncall-resend-preflight.mjs",
        ...args,
      ],
      { env: { ...process.env, ...f.env, ...patch }, encoding: "utf8" },
    );
    assert.equal(child.status, status);
    assert.match(child.stdout + child.stderr, /NO REQUEST; NO SEND/);
    assert.ok(
      !(child.stdout + child.stderr).includes(f.env.ONCALL_RESEND_API_KEY),
    );
  }
});

test("local HTTP fake accepts REST payload; guard still rejects external requests", async (t) => {
  const f = fixture(t),
    captured = [];
  const server = http.createServer((req, res) => {
    assert.equal(req.method, "POST");
    assert.equal(req.url, "/emails");
    assert.equal(
      req.headers.authorization,
      "Bearer " + f.env.ONCALL_RESEND_API_KEY,
    );
    let body = "";
    req.on("data", (b) => (body += b));
    req.on("end", () => {
      captured.push(JSON.parse(body));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ id: "00000000-0000-4000-8000-000000000001" }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  const provider = createResendEmailProvider({
    store: f.store,
    env: f.env,
    now: f.now,
    request: (_url, opts) =>
      fetch(`http://127.0.0.1:${server.address().port}/emails`, opts),
  });
  await provider.trigger(f.payload("trigger"));
  assert.equal(captured.length, 1);
  const before = networkGuardStats().blockedConnections;
  assert.throws(
    () => fetch("https://api.resend.com/emails"),
    /OFFLINE_NETWORK_BLOCKED/,
  );
  assert.equal(networkGuardStats().blockedConnections, before + 1);
});

test("all persisted records and logs exclude key, authorization and provider error bodies", async (t) => {
  const f = fixture(t, 403),
    logs = [];
  for (const name of ["log", "warn", "error", "info", "debug"])
    t.mock.method(console, name, (...args) => logs.push(args.join(" ")));
  await assert.rejects(f.reopen().trigger(f.payload("trigger")));
  function walk(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? walk(join(dir, e.name))
        : [readFileSync(join(dir, e.name), "utf8")],
    );
  }
  const text = [...logs, ...walk(f.directory)].join("\n");
  assert.ok(!text.includes(f.env.ONCALL_RESEND_API_KEY));
  assert.ok(
    !text.includes(Buffer.from(f.env.ONCALL_RESEND_API_KEY).toString("base64")),
  );
  assert.ok(!text.includes("Bearer"));
});

test("RunStore resume reconciles accepted trigger, human ACK, resolve, evidence without duplicates", async (t) => {
  const f = fixture(t),
    base = join(f.directory, "runs");
  let firstRequest = true;
  const delayedRequest = async (...args) => {
    if (firstRequest) {
      firstRequest = false;
      await new Promise((resolve) => setTimeout(resolve, 3200));
    }
    return f.request(...args);
  };
  assert.ok(ONCALL_PHASE_TIMEOUT_MS > RESEND_TRANSPORT_TIMEOUT_MS);
  let store = new RunStore(base, "resend-test", { create: true });
  const config = {
    drillId: "resend-test",
    correlationKey: "drill:resend-test",
    mode: "LIVE_DRILL",
    environment: "drill",
    liveApproval: approval(f.env),
  };
  let provider = createResendEmailProvider({
    store,
    env: f.env,
    now: f.now,
    request: delayedRequest,
  });
  let runner = new OnCallDrill(config, {
    provider,
    persistence: store,
    auditPath: store.auditPath,
    now: f.now,
  });
  const resume = async () => {
    store.close();
    store = new RunStore(base, "resend-test");
    provider = createResendEmailProvider({
      store,
      env: f.env,
      now: f.now,
      request: delayedRequest,
    });
    runner = await OnCallDrill.resume(config, {
      provider,
      persistence: store,
      now: f.now,
    });
  };
  try {
    await runner.precheck();
    await resume();
    await runner.trigger();
    await resume();
    await runner.deliveryReceipt();
    assert.equal(runner.evidence.humanEvents.length, 0);
    // Explicit synthetic fixture input only; no claim of a real human response.
    await runner.humanAck({
      kind: "human_ack",
      actorRef: "primary-recipient",
      recipient: EMAIL_PLAN.primary_recipient,
      identityConfirmed: true,
      evidenceRef: "synthetic:test",
      receiptConfirmed: true,
      correlationKey: config.correlationKey,
      receiptAtUtc: f.now(),
      acknowledgedAtUtc: f.now(),
    });
    await resume();
    await runner.resolve(config.correlationKey);
    await resume();
    await runner.resolveReceipt();
    await runner.finalize();
    assert.equal(runner.evidence.result, "PASS");
    for (const patch of [
      { provider_message_id: null },
      { http_status: 500 },
      { api_result: "UNKNOWN" },
      { provider: "smtp" },
    ]) {
      const invalid = structuredClone(runner.evidence);
      Object.assign(invalid.email.transportEvents[0], patch);
      assert.throws(
        () => validateDrillEvidence(invalid),
        /EVIDENCE_INCOMPLETE/,
      );
    }
    assert.equal(
      runner.evidence.operationalStatuses.human,
      "HUMAN EXTERNAL NOTIFICATION / ON-CALL: PENDING REAL HUMAN DRILL",
    );
    assert.equal(f.events.length, 2);
    assert.equal(
      runner.evidence.receiptEvents[0].verificationMethod,
      "RESEND_API_ACCEPTANCE",
    );
  } finally {
    store.close();
  }
});

const fixtureEnv = () => ({
  ONCALL_EMAIL_PROVIDER: "resend",
  ONCALL_RESEND_API_KEY: "re_synthetic_test_not_a_real_key",
  ONCALL_EMAIL_FROM: EMAIL_PLAN.email_from,
  ONCALL_EMAIL_PRIMARY: EMAIL_PLAN.primary_recipient,
  ONCALL_EMAIL_BACKUP: EMAIL_PLAN.backup_recipient,
  ONCALL_EMAIL_SEND: "true",
});
function approval(env) {
  return {
    send_approved: true,
    reference: "synthetic-test-approval",
    provider_confirmed: true,
    provider_binding: resendBinding(resendConfiguration(env)),
    from: EMAIL_PLAN.email_from,
    primary: EMAIL_PLAN.primary_recipient,
    backup: EMAIL_PLAN.backup_recipient,
    window_confirmed: true,
    window_start: EMAIL_PLAN.window_start,
    window_end: EMAIL_PLAN.window_end,
  };
}
function fixture(t, behavior = "accept") {
  const directory = mkdtempSync(join(tmpdir(), "resend-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const env = fixtureEnv();
  let at = EMAIL_PLAN.window_start;
  const events = [];
  const request = async (url, options) => {
    assert.equal(url, "https://api.resend.com/emails");
    assert.equal(options.redirect, "error");
    assert.equal(
      options.headers.Authorization,
      "Bearer " + env.ONCALL_RESEND_API_KEY,
    );
    events.push({
      body: JSON.parse(options.body),
      idempotencyKey: options.headers["Idempotency-Key"],
    });
    if (behavior === "drop") throw new Error(env.ONCALL_RESEND_API_KEY);
    if (behavior === "timeout") return new Promise(() => {});
    if (behavior === "malformed")
      return new Response("not JSON " + env.ONCALL_RESEND_API_KEY, {
        status: 200,
      });
    if (behavior === "missing-id")
      return Response.json({ secret: env.ONCALL_RESEND_API_KEY });
    if (behavior === "echo-id")
      return Response.json({ id: env.ONCALL_RESEND_API_KEY });
    return Response.json(
      typeof behavior === "number"
        ? { message: env.ONCALL_RESEND_API_KEY }
        : {
            id:
              "00000000-0000-4000-8000-" +
              String(events.length).padStart(12, "0"),
          },
      { status: typeof behavior === "number" ? behavior : 200 },
    );
  };
  const state = {
    run_id: "resend-test",
    drill_id: "resend-test",
    correlation_key: "drill:resend-test",
    mode: "LIVE_DRILL",
    environment: "drill",
    provider: "resend",
    terminal_status: "ACTIVE",
    failure_reason: null,
    current_phase: "TRIGGER",
    phase_status: "STARTED",
    live_approval: approval(env),
    evidence: { result: "NOT_EXECUTED", dispatchEvents: [], humanEvents: [] },
  };
  const store = { directory, loadForTransport: () => structuredClone(state) };
  const reopen = () =>
    createResendEmailProvider({ store, env, now: () => at, request });
  const payload = (action) => {
    const p = { correlationId: state.correlation_key, eventAction: action };
    state.current_phase = {
      trigger: "TRIGGER",
      resolve: "RESOLVE",
      escalation: "HUMAN_ACK",
    }[action];
    state.evidence.dispatchEvents = [
      {
        action: action.toUpperCase(),
        payloadSha256: digest(p),
        outcome: "PENDING",
      },
    ];
    return p;
  };
  return {
    directory,
    env,
    state,
    store,
    reopen,
    payload,
    events,
    request,
    set: (value) => {
      at = value;
    },
    now: () => at,
  };
}

for (const key of [
  "ONCALL_EMAIL_FROM",
  "ONCALL_EMAIL_PRIMARY",
  "ONCALL_EMAIL_BACKUP",
]) {
  test(`allowlist rejects wrong ${key}`, () =>
    assert.throws(() =>
      resendConfiguration({ ...fixtureEnv(), [key]: "wrong@example.invalid" }),
    ));
}
for (const patch of [
  { mode: "DRY_RUN" },
  { terminal_status: "FINALIZED" },
  { failure_reason: "CONTRADICTION" },
  { drill_id: "bad id" },
  { live_approval: null },
]) {
  test(`live gate rejects ${JSON.stringify(patch)}`, (t) => {
    const f = fixture(t);
    Object.assign(f.state, patch);
    assert.throws(() =>
      assertResendGate({
        config: resendConfiguration(f.env),
        env: f.env,
        state: f.state,
        now: f.now(),
      }),
    );
    assert.equal(f.events.length, 0);
  });
}
test("send switch exact true, provider binding and confirmation required", (t) => {
  const f = fixture(t),
    call = () =>
      assertResendGate({
        config: resendConfiguration(f.env),
        env: f.env,
        state: f.state,
        now: f.now(),
      });
  for (const value of [undefined, "YES", "false"]) {
    f.env.ONCALL_EMAIL_SEND = value;
    assert.throws(call);
  }
  f.env.ONCALL_EMAIL_SEND = "true";
  f.state.live_approval.provider_confirmed = false;
  assert.throws(call);
  f.state.live_approval.provider_confirmed = true;
  f.state.live_approval.provider_binding = "0".repeat(64);
  assert.throws(call);
});
test("clock is injected: start included, end excluded; wrong/unconfirmed window rejected", (t) => {
  const f = fixture(t),
    call = () =>
      assertResendGate({
        config: resendConfiguration(f.env),
        env: f.env,
        state: f.state,
        now: f.now(),
      });
  assert.equal(call(), true);
  for (const at of [
    "2026-11-16T08:59:59.999Z",
    "2026-11-16T09:30:00.000Z",
    "2026-11-20T09:00:00.000Z",
    "invalid",
  ]) {
    f.set(at);
    assert.throws(call);
  }
  f.set(EMAIL_PLAN.window_start);
  f.state.live_approval.window_confirmed = false;
  assert.throws(call);
  f.state.live_approval.window_confirmed = true;
  f.state.live_approval.window_end = "2026-11-16T10:30:00.000Z";
  assert.throws(call);
});
test("CC/BCC, extra envelope, recipients and correlation rejected before connection", async (t) => {
  const f = fixture(t),
    p = f.reopen();
  for (const extra of [
    { cc: [] },
    { bcc: "bad@example.invalid" },
    { envelope: {} },
    { recipient: "bad@example.invalid" },
    { correlationId: "foreign" },
  ]) {
    const payload = { ...f.payload("trigger"), ...extra };
    f.state.evidence.dispatchEvents[0].payloadSha256 = digest(payload);
    await assert.rejects(p.trigger(payload));
  }
  assert.equal(f.events.length, 0);
});

test("existing runner and RunStore persist RESEND attempt; uncertain result blocks resume", async (t) => {
  const f = fixture(t, "drop");
  let store = new RunStore(join(f.directory, "runs"), "resend-test", {
    create: true,
  });
  const config = {
    drillId: "resend-test",
    correlationKey: "drill:resend-test",
    mode: "LIVE_DRILL",
    environment: "drill",
    liveApproval: approval(f.env),
  };
  let p = createResendEmailProvider({
    store,
    env: f.env,
    now: f.now,
    request: f.request,
  });
  const runner = new OnCallDrill(config, {
    provider: p,
    persistence: store,
    auditPath: store.auditPath,
    now: f.now,
  });
  try {
    await runner.precheck();
    await assert.rejects(runner.trigger(), /RESEND_OPERATOR_REVIEW_REQUIRED/);
    assert.equal(
      runner.evidence.email.transportEvents[0].ambiguity_state,
      "OPERATOR_REVIEW_REQUIRED",
    );
    store.close();
    store = new RunStore(join(f.directory, "runs"), "resend-test");
    p = createResendEmailProvider({
      store,
      env: f.env,
      now: f.now,
      request: f.request,
    });
    await assert.rejects(
      OnCallDrill.resume(config, {
        provider: p,
        persistence: store,
        now: f.now,
      }),
      /RUN_TERMINAL/,
    );
    assert.equal(f.events.length, 1);
  } finally {
    store.close();
  }
});

test("transport timeout yields TIMEOUT_UNKNOWN and keeps the send non-retryable", async (t) => {
  const f = fixture(t, "timeout");
  const store = new RunStore(join(f.directory, "timeout-runs"), "resend-test", {
    create: true,
  });
  const config = {
    drillId: "resend-test",
    correlationKey: "drill:resend-test",
    mode: "LIVE_DRILL",
    environment: "drill",
    liveApproval: approval(f.env),
  };
  const provider = createResendEmailProvider({
    store,
    env: f.env,
    now: f.now,
    request: f.request,
  });
  const runner = new OnCallDrill(config, {
    provider,
    persistence: store,
    auditPath: store.auditPath,
    now: f.now,
  });
  try {
    await runner.precheck();
    await assert.rejects(runner.trigger(), /TIMEOUT_UNKNOWN/);
    assert.equal(runner.evidence.executionStatus, "ABORTED");
    assert.equal(runner.evidence.result, "FAIL");
    assert.equal(
      runner.evidence.email.transportEvents[0].transport_result,
      "TIMEOUT",
    );
    assert.equal(
      runner.evidence.email.transportEvents[0].ambiguity_state,
      "OPERATOR_REVIEW_REQUIRED",
    );
    await assert.rejects(runner.trigger(), /INVALID_TRANSITION/);
    assert.equal(f.events.length, 1);
  } finally {
    store.close();
  }
});

test("process crash after RESEND acceptance resumes from durable receipt without another send", async (t) => {
  const f = fixture(t),
    base = join(f.directory, "crash-runs");
  let store = new RunStore(base, "resend-test", { create: true });
  const config = {
    drillId: "resend-test",
    correlationKey: "drill:resend-test",
    mode: "LIVE_DRILL",
    environment: "drill",
    liveApproval: approval(f.env),
  };
  let provider = createResendEmailProvider({
    store,
    env: f.env,
    now: f.now,
    request: f.request,
  });
  let runner = new OnCallDrill(config, {
    provider,
    persistence: store,
    auditPath: store.auditPath,
    now: f.now,
  });
  await runner.precheck();
  store.close();
  const script = `
    import {RunStore} from './scripts/oncall-run-store.mjs';
    import {OnCallDrill} from './scripts/oncall-drill.mjs';
    import {createResendEmailProvider} from './scripts/oncall-resend-provider.mjs';
    const fakeRequest=async()=>Response.json({id:"00000000-0000-4000-8000-000000000001"});
    const store=new RunStore(${JSON.stringify(base)},'resend-test');
    const p=createResendEmailProvider({store,env:process.env,now:()=>${JSON.stringify(f.now())},request:fakeRequest});
    const wrapped={...p,async trigger(value,options){await p.trigger(value,options);process.exit(79)}};
    const r=await OnCallDrill.resume(${JSON.stringify(config)},{provider:wrapped,persistence:store,now:()=>${JSON.stringify(f.now())}});
    await r.trigger();`;
  const child = spawnSync(
    process.execPath,
    [
      "--import",
      "./scripts/oncall-network-guard.mjs",
      "--input-type=module",
      "-e",
      script,
    ],
    { env: { ...process.env, ...f.env }, encoding: "utf8" },
  );
  assert.equal(child.status, 79, child.stderr);
  store = new RunStore(base, "resend-test");
  try {
    provider = createResendEmailProvider({
      store,
      env: f.env,
      now: f.now,
      request: f.request,
    });
    runner = await OnCallDrill.resume(config, {
      provider,
      persistence: store,
      now: f.now,
    });
    await runner.trigger();
    await runner.deliveryReceipt();
    assert.equal(runner.phase, "HUMAN_ACK");
    assert.equal(f.events.length, 0);
    assert.equal(
      runner.evidence.email.transportEvents[0].transport_result,
      "RESEND_ACCEPTED",
    );
  } finally {
    store.close();
  }
});
