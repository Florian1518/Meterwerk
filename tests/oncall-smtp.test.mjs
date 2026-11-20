import assert from "node:assert/strict";
import test from "node:test";
import { EventEmitter } from "node:events";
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
  smtpConfiguration,
  smtpBinding,
  assertSmtpGate,
  digest,
} from "../scripts/oncall-smtp-config.mjs";
import { smtpOptions, sendSmtp } from "../scripts/oncall-smtp-transport.mjs";
import { createSmtpEmailProvider } from "../scripts/oncall-smtp-provider.mjs";
import { EMAIL_PLAN } from "../scripts/oncall-email-provider.mjs";
import { OnCallDrill } from "../scripts/oncall-drill.mjs";
import { RunStore } from "../scripts/oncall-run-store.mjs";
import { networkGuardStats } from "../scripts/oncall-network-guard.mjs";

const fixtureEnv = () => ({
  ONCALL_EMAIL_PROVIDER: "smtp",
  ONCALL_SMTP_HOST: "127.0.0.1",
  ONCALL_SMTP_PORT: "2525",
  ONCALL_SMTP_SECURE: "false",
  ONCALL_SMTP_USER: "synthetic-test-smtp-user",
  ONCALL_SMTP_PASSWORD: "synthetic-test-smtp-password",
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
    provider_binding: smtpBinding(smtpConfiguration(env)),
    from: EMAIL_PLAN.email_from,
    primary: EMAIL_PLAN.primary_recipient,
    backup: EMAIL_PLAN.backup_recipient,
    window_confirmed: true,
    window_start: EMAIL_PLAN.window_start,
    window_end: EMAIL_PLAN.window_end,
  };
}
function fakeConnection(behavior = "accept", observe = () => {}) {
  return class extends EventEmitter {
    secure = true;
    constructor(options) {
      super();
      observe("options", options);
    }
    connect(callback) {
      observe("connect");
      queueMicrotask(() =>
        behavior === "connection"
          ? callback({
              code: "ECONNECTION",
              message: "synthetic-test-smtp-password",
            })
          : callback(),
      );
    }
    login(auth, callback) {
      observe("auth", auth);
      queueMicrotask(() =>
        behavior === "auth"
          ? callback({ code: "EAUTH", message: "synthetic-test-smtp-password" })
          : callback(),
      );
    }
    send(envelope, message, callback) {
      observe("send", { envelope, message: message.toString() });
      if (behavior === "timeout") return;
      queueMicrotask(() => {
        if (behavior === "reject")
          return callback({
            responseCode: 550,
            message: "synthetic-test-smtp-password",
          });
        if (behavior === "ambiguous")
          return callback({
            code: "ECONNECTION",
            message: "synthetic-test-smtp-password",
          });
        callback(null, {
          accepted: envelope.to,
          rejected: [],
          response: "250 synthetic-test-smtp-password",
        });
      });
    }
    close() {
      observe("close");
    }
  };
}
function fixture(t, behavior = "accept") {
  const directory = mkdtempSync(join(tmpdir(), "smtp-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const env = fixtureEnv();
  let at = EMAIL_PLAN.window_start;
  const events = [];
  const Connection = fakeConnection(behavior, (kind, data) =>
    events.push({ kind, data }),
  );
  const state = {
    run_id: "smtp-test",
    drill_id: "smtp-test",
    correlation_key: "drill:smtp-test",
    mode: "LIVE_DRILL",
    environment: "drill",
    provider: "smtp",
    terminal_status: "ACTIVE",
    failure_reason: null,
    current_phase: "TRIGGER",
    phase_status: "STARTED",
    live_approval: approval(env),
    evidence: { result: "NOT_EXECUTED", dispatchEvents: [], humanEvents: [] },
  };
  const store = { directory, loadForTransport: () => structuredClone(state) };
  const reopen = () =>
    createSmtpEmailProvider({ store, env, now: () => at, Connection });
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
    Connection,
    set: (value) => {
      at = value;
    },
    now: () => at,
  };
}

for (const key of [
  "ONCALL_SMTP_HOST",
  "ONCALL_SMTP_PORT",
  "ONCALL_SMTP_USER",
  "ONCALL_SMTP_PASSWORD",
  "ONCALL_SMTP_SECURE",
]) {
  test(`configuration fails closed without ${key}`, () => {
    const env = fixtureEnv();
    delete env[key];
    assert.throws(() => smtpConfiguration(env));
  });
}
for (const key of [
  "ONCALL_EMAIL_FROM",
  "ONCALL_EMAIL_PRIMARY",
  "ONCALL_EMAIL_BACKUP",
]) {
  test(`allowlist rejects wrong ${key}`, () =>
    assert.throws(() =>
      smtpConfiguration({ ...fixtureEnv(), [key]: "wrong@example.invalid" }),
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
      assertSmtpGate({
        config: smtpConfiguration(f.env),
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
      assertSmtpGate({
        config: smtpConfiguration(f.env),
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
      assertSmtpGate({
        config: smtpConfiguration(f.env),
        env: f.env,
        state: f.state,
        now: f.now(),
      });
  assert.equal(call(), true);
  for (const at of [
    "2026-11-16T08:59:59.999Z",
    "2026-11-16T09:30:00.000Z",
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
test("TLS options enforce certificate validation and mandatory STARTTLS or implicit TLS", () => {
  for (const secure of [true, false]) {
    const o = smtpOptions({ ...smtpConfiguration(fixtureEnv()), secure });
    assert.equal(o.secure, secure);
    assert.equal(o.requireTLS, !secure);
    assert.equal(o.tls.rejectUnauthorized, true);
    assert.equal(o.ignoreTLS, false);
    assert.equal(o.opportunisticTLS, false);
    assert.equal(o.logger, false);
    assert.equal(o.debug, false);
  }
});
for (const [behavior, expected, ambiguity] of [
  ["auth", "AUTH_FAILED", "NONE"],
  ["connection", "CONNECTION_FAILED", "NONE"],
  ["reject", "SMTP_REJECTED", "NONE"],
  ["ambiguous", "CONNECTION_FAILED", "OPERATOR_REVIEW_REQUIRED"],
]) {
  test(`${behavior} is redacted and never retried after reopen`, async (t) => {
    const f = fixture(t, behavior),
      payload = f.payload("trigger");
    await assert.rejects(f.reopen().trigger(payload), /SMTP_/);
    const e = f.reopen().emailEvidence().transportEvents[0];
    assert.equal(e.transport_result, expected);
    assert.equal(e.ambiguity_state, ambiguity);
    await assert.rejects(f.reopen().trigger(payload));
    assert.equal(f.events.filter((e) => e.kind === "connect").length, 1);
    assert.ok(!JSON.stringify(e).includes(f.env.ONCALL_SMTP_PASSWORD));
    assert.ok(!JSON.stringify(e).includes(f.env.ONCALL_SMTP_USER));
  });
}
test("timeout after DATA submission is ambiguous and abort closes connection", async () => {
  const controller = new AbortController(),
    calls = [];
  const pending = sendSmtp({
    config: smtpConfiguration(fixtureEnv()),
    mail: {
      from: EMAIL_PLAN.email_from,
      to: EMAIL_PLAN.primary_recipient,
      subject: "TEST",
      body: "TEST",
      messageId: "<test@example.invalid>",
      timestamp: EMAIL_PLAN.window_start,
      drillId: "test",
      correlationKey: "test",
    },
    beforeEnvelope() {},
    signal: controller.signal,
    Connection: fakeConnection("timeout", (kind) => calls.push(kind)),
    timeoutMs: 25,
  });
  const result = await pending;
  assert.equal(result.transport_result, "TIMEOUT");
  assert.equal(result.ambiguity_state, "OPERATOR_REVIEW_REQUIRED");
  assert.ok(calls.includes("close"));
});
test("trigger, escalation, resolve share binding and message IDs; duplicates prevented across resume", async (t) => {
  const f = fixture(t);
  const trigger = await f.reopen().trigger(f.payload("trigger"));
  await assert.rejects(f.reopen().trigger(f.payload("trigger")), /DUPLICATE/);
  f.payload("escalation");
  f.set("2026-11-16T09:04:59.999Z");
  await assert.rejects(f.reopen().escalate(), /ACK_DEADLINE/);
  f.set("2026-11-16T09:05:00.000Z");
  await f.reopen().escalate();
  await assert.rejects(f.reopen().escalate(), /DUPLICATE/);
  const resolve = await f.reopen().resolve(f.payload("resolve"));
  await assert.rejects(f.reopen().resolve(f.payload("resolve")), /DUPLICATE/);
  assert.equal(trigger.correlationId, resolve.correlationId);
  assert.notEqual(trigger.provider_message_id, resolve.provider_message_id);
  const evidence = f.reopen().emailEvidence();
  assert.equal(evidence.backup_independent, true);
  assert.equal(evidence.transportEvents.length, 3);
  for (const e of evidence.transportEvents) {
    assert.equal(e.transport_result, "SMTP_ACCEPTED");
    assert.ok(e.server_accept_timestamp);
  }
  const mails = f.events.filter((e) => e.kind === "send");
  assert.equal(mails.length, 3);
  assert.equal(mails[1].data.envelope.to[0], EMAIL_PLAN.backup_recipient);
  assert.match(
    mails[0].data.message,
    /X-Meterwerk-Correlation: drill:smtp-test/,
  );
  assert.match(mails[2].data.message, /RESOLVED/);
  assert.ok(!JSON.stringify(evidence).includes(f.env.ONCALL_SMTP_PASSWORD));
});
test("crash reservation is ambiguous on resume and never dispatched", async (t) => {
  const f = fixture(t);
  f.reopen();
  mkdirSync(join(f.directory, "smtp", "trigger"));
  await assert.rejects(
    f.reopen().trigger(f.payload("trigger")),
    /OPERATOR_REVIEW/,
  );
  assert.equal(
    f.reopen().emailEvidence().transportEvents[0].ambiguity_state,
    "OPERATOR_REVIEW_REQUIRED",
  );
  assert.equal(f.events.length, 0);
});
test("gate rechecked after authentication; expired window prevents envelope", async (t) => {
  const f = fixture(t),
    Connection = fakeConnection("accept", (kind) => {
      if (kind === "auth") f.set(EMAIL_PLAN.window_end);
    });
  const p = createSmtpEmailProvider({
    store: f.store,
    env: f.env,
    now: f.now,
    Connection,
  });
  await assert.rejects(
    p.trigger(f.payload("trigger")),
    /SMTP_TRANSPORT_FAILED/,
  );
  assert.equal(
    p.emailEvidence().transportEvents[0].transport_result,
    "GATE_REVOKED",
  );
});
test("existing runner and RunStore persist SMTP attempt; uncertain result blocks resume", async (t) => {
  const f = fixture(t, "ambiguous");
  let store = new RunStore(join(f.directory, "runs"), "smtp-test", {
    create: true,
  });
  const config = {
    drillId: "smtp-test",
    correlationKey: "drill:smtp-test",
    mode: "LIVE_DRILL",
    environment: "drill",
    liveApproval: approval(f.env),
  };
  let p = createSmtpEmailProvider({
    store,
    env: f.env,
    now: f.now,
    Connection: f.Connection,
  });
  const runner = new OnCallDrill(config, {
    provider: p,
    persistence: store,
    auditPath: store.auditPath,
    now: f.now,
  });
  try {
    await runner.precheck();
    await assert.rejects(runner.trigger(), /SMTP_OPERATOR_REVIEW_REQUIRED/);
    assert.equal(
      runner.evidence.email.transportEvents[0].ambiguity_state,
      "OPERATOR_REVIEW_REQUIRED",
    );
    store.close();
    store = new RunStore(join(f.directory, "runs"), "smtp-test");
    p = createSmtpEmailProvider({
      store,
      env: f.env,
      now: f.now,
      Connection: f.Connection,
    });
    await assert.rejects(
      OnCallDrill.resume(config, {
        provider: p,
        persistence: store,
        now: f.now,
      }),
      /RUN_TERMINAL/,
    );
    assert.equal(f.events.filter((e) => e.kind === "connect").length, 1);
  } finally {
    store.close();
  }
});
test("preflight checks configuration only, rejects connectivity arguments and redacts credentials", (t) => {
  const f = fixture(t),
    before = networkGuardStats();
  for (const [args, status] of [
    [[], 0],
    [["--connect"], 1],
  ]) {
    const child = spawnSync(
      process.execPath,
      [
        "--import",
        "./scripts/oncall-network-guard.mjs",
        "scripts/oncall-email-preflight.mjs",
        ...args,
      ],
      { env: { ...process.env, ...f.env }, encoding: "utf8" },
    );
    assert.equal(child.status, status);
    assert.ok(
      !(child.stdout + child.stderr).includes(f.env.ONCALL_SMTP_PASSWORD),
    );
  }
  assert.deepEqual(networkGuardStats(), before);
});
test("no credentials in persisted files", async (t) => {
  const f = fixture(t);
  await f.reopen().trigger(f.payload("trigger"));
  const walk = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? walk(join(dir, e.name))
        : [readFileSync(join(dir, e.name), "utf8")],
    );
  const files = walk(f.directory).join("\n");
  for (const secret of [
    f.env.ONCALL_SMTP_USER,
    f.env.ONCALL_SMTP_PASSWORD,
    Buffer.from(
      `\0${f.env.ONCALL_SMTP_USER}\0${f.env.ONCALL_SMTP_PASSWORD}`,
    ).toString("base64"),
  ])
    assert.ok(!files.includes(secret));
});
import net from "node:net";
import tls from "node:tls";
import SMTPConnection from "nodemailer/lib/smtp-connection";

async function loopbackServer(
  t,
  credentials,
  { implicit = false, advertiseTLS = true, dropData = false } = {},
) {
  const sockets = new Set(),
    received = { auth: 0, messages: 0 };
  const context = tls.createSecureContext(credentials);
  function protocol(socket, secured, greeting = true) {
    sockets.add(socket);
    socket.on("error", () => {});
    socket.on("close", () => sockets.delete(socket));
    if (greeting) socket.write("220 local.smtp.invalid ESMTP\r\n");
    let buffer = "",
      data = false;
    socket.on("data", (chunk) => {
      buffer += chunk.toString();
      while (buffer.includes("\r\n")) {
        const end = buffer.indexOf("\r\n"),
          line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (data) {
          if (line === ".") {
            data = false;
            received.messages++;
            if (dropData) socket.destroy();
            else socket.write("250 2.0.0 queued as local-fixture\r\n");
          }
          continue;
        }
        if (line.startsWith("EHLO"))
          socket.write(
            `250-local.smtp.invalid\r\n${!secured && advertiseTLS ? "250-STARTTLS\r\n" : ""}250 AUTH PLAIN LOGIN\r\n`,
          );
        else if (line === "STARTTLS" && advertiseTLS) {
          socket.removeAllListeners("data");
          socket.write("220 Ready for TLS\r\n", () => {
            const wrapped = new tls.TLSSocket(socket, {
              isServer: true,
              secureContext: context,
            });
            protocol(wrapped, true, false);
          });
          return;
        } else if (line.startsWith("AUTH")) {
          received.auth++;
          socket.write(
            secured ? "235 2.7.0 authenticated\r\n" : "530 TLS required\r\n",
          );
        } else if (line.startsWith("MAIL FROM") || line.startsWith("RCPT TO"))
          socket.write("250 OK\r\n");
        else if (line === "DATA") {
          data = true;
          socket.write("354 End with dot\r\n");
        } else if (line === "QUIT") socket.end("221 Bye\r\n");
        else socket.write("500 unsupported\r\n");
      }
    });
  }
  const server = implicit
    ? tls.createServer(credentials, (socket) => protocol(socket, true))
    : net.createServer((socket) => protocol(socket, false));
  server.on("tlsClientError", () => {});
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  });
  return { port: server.address().port, received };
}

test("actual Nodemailer SMTP on loopback: STARTTLS, implicit TLS, certificate rejection, missing STARTTLS and uncertain DATA", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "smtp-cert-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const keyPath = join(directory, "key.pem"),
    certPath = join(directory, "cert.pem");
  const executable =
    process.platform === "win32"
      ? "C:/Program Files/Git/usr/bin/openssl.exe"
      : "openssl";
  const generated = spawnSync(
    executable,
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      keyPath,
      "-out",
      certPath,
      "-days",
      "1",
      "-subj",
      "/CN=127.0.0.1",
      "-addext",
      "subjectAltName=IP:127.0.0.1",
    ],
    { encoding: "utf8" },
  );
  assert.equal(
    generated.status,
    0,
    "local ephemeral certificate generation must succeed",
  );
  const credentials = {
    key: readFileSync(keyPath),
    cert: readFileSync(certPath),
  };
  class TrustedLocalConnection extends SMTPConnection {
    constructor(options) {
      super({ ...options, tls: { ...options.tls, ca: credentials.cert } });
    }
  }
  for (const scenario of [
    { implicit: false },
    { implicit: true },
    { implicit: true, untrusted: true },
    { advertiseTLS: false },
    { dropData: true },
  ]) {
    await t.test(JSON.stringify(scenario), async (t) => {
      const server = await loopbackServer(t, credentials, scenario);
      const result = await sendSmtp({
        config: {
          ...smtpConfiguration(fixtureEnv()),
          port: server.port,
          secure: !!scenario.implicit,
        },
        mail: {
          from: EMAIL_PLAN.email_from,
          to: EMAIL_PLAN.primary_recipient,
          subject: "TEST / DRILL",
          body: "Synthetic local SMTP fixture only",
          messageId: "<loopback@example.invalid>",
          timestamp: EMAIL_PLAN.window_start,
          drillId: "loopback",
          correlationKey: "drill:loopback",
        },
        beforeEnvelope() {},
        Connection: scenario.untrusted
          ? SMTPConnection
          : TrustedLocalConnection,
        timeoutMs: 3000,
      });
      if (scenario.untrusted || scenario.advertiseTLS === false) {
        assert.notEqual(result.transport_result, "SMTP_ACCEPTED");
        assert.equal(server.received.auth, 0);
        assert.equal(server.received.messages, 0);
      } else {
        assert.equal(server.received.messages, 1);
        assert.equal(
          result.ambiguity_state,
          scenario.dropData ? "OPERATOR_REVIEW_REQUIRED" : "NONE",
        );
        if (!scenario.dropData)
          assert.equal(result.transport_result, "SMTP_ACCEPTED");
      }
    });
  }
});

test("runner resumes accepted SMTP trigger and escalation without duplicate transmission or synthetic ACK", async (t) => {
  const f = fixture(t),
    base = join(f.directory, "accepted-runs");
  let store = new RunStore(base, "smtp-test", { create: true });
  const config = {
    drillId: "smtp-test",
    correlationKey: "drill:smtp-test",
    mode: "LIVE_DRILL",
    environment: "drill",
    liveApproval: approval(f.env),
  };
  let provider = createSmtpEmailProvider({
    store,
    env: f.env,
    now: f.now,
    Connection: f.Connection,
  });
  let runner = new OnCallDrill(config, {
    provider,
    persistence: store,
    auditPath: store.auditPath,
    now: f.now,
  });
  const resume = async () => {
    store.close();
    store = new RunStore(base, "smtp-test");
    provider = createSmtpEmailProvider({
      store,
      env: f.env,
      now: f.now,
      Connection: f.Connection,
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
    f.set("2026-11-16T09:05:00.000Z");
    await resume();
    await runner.escalate();
    await resume();
    assert.equal(runner.phase, "HUMAN_ACK");
    assert.equal(runner.evidence.humanEvents.length, 0);
    assert.equal(runner.evidence.email.transportEvents.length, 2);
    assert.equal(f.events.filter((e) => e.kind === "send").length, 2);
    await assert.rejects(runner.escalate());
    await assert.rejects(
      runner.humanAck({
        kind: "synthetic_human_ack",
        actorRef: "primary-recipient",
        evidenceRef: "synthetic:test",
        receiptConfirmed: true,
        correlationKey: config.correlationKey,
        receiptAtUtc: EMAIL_PLAN.window_start,
        acknowledgedAtUtc: f.now(),
      }),
      /HUMAN_ACK_INVALID/,
    );
  } finally {
    store.close();
  }
});

test("transport never logs provider errors containing credentials", async (t) => {
  const f = fixture(t, "auth"),
    captured = [];
  for (const method of ["log", "error", "warn", "debug", "info"])
    t.mock.method(console, method, (...args) => captured.push(args.join(" ")));
  await assert.rejects(f.reopen().trigger(f.payload("trigger")));
  assert.ok(!captured.join("\n").includes(f.env.ONCALL_SMTP_PASSWORD));
  assert.ok(!captured.join("\n").includes(f.env.ONCALL_SMTP_USER));
});

test("process crash after SMTP acceptance resumes from durable receipt without another send", async (t) => {
  const f = fixture(t),
    base = join(f.directory, "crash-runs");
  let store = new RunStore(base, "smtp-test", { create: true });
  const config = {
    drillId: "smtp-test",
    correlationKey: "drill:smtp-test",
    mode: "LIVE_DRILL",
    environment: "drill",
    liveApproval: approval(f.env),
  };
  let provider = createSmtpEmailProvider({
    store,
    env: f.env,
    now: f.now,
    Connection: f.Connection,
  });
  let runner = new OnCallDrill(config, {
    provider,
    persistence: store,
    auditPath: store.auditPath,
    now: f.now,
  });
  await runner.precheck();
  store.close();
  const script = `import {EventEmitter} from 'node:events';
    import {RunStore} from './scripts/oncall-run-store.mjs';
    import {OnCallDrill} from './scripts/oncall-drill.mjs';
    import {createSmtpEmailProvider} from './scripts/oncall-smtp-provider.mjs';
    class Fake extends EventEmitter { secure=true; connect(cb){cb()} login(auth,cb){cb()} send(e,m,cb){cb(null,{accepted:e.to,rejected:[]})} close(){} }
    const store=new RunStore(${JSON.stringify(base)},'smtp-test');
    const p=createSmtpEmailProvider({store,env:process.env,now:()=>${JSON.stringify(f.now())},Connection:Fake});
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
  store = new RunStore(base, "smtp-test");
  try {
    provider = createSmtpEmailProvider({
      store,
      env: f.env,
      now: f.now,
      Connection: f.Connection,
    });
    runner = await OnCallDrill.resume(config, {
      provider,
      persistence: store,
      now: f.now,
    });
    await runner.trigger();
    await runner.deliveryReceipt();
    assert.equal(runner.phase, "HUMAN_ACK");
    assert.equal(f.events.filter((e) => e.kind === "connect").length, 0);
    assert.equal(
      runner.evidence.email.transportEvents[0].transport_result,
      "SMTP_ACCEPTED",
    );
  } finally {
    store.close();
  }
});
for (const backup of [false, true]) {
  test(`synthetic SMTP fixture: ${backup ? "backup after escalation" : "primary"} ACK authorizes Resolve`, async (t) => {
    const f = fixture(t),
      base = join(f.directory, "ack-runs");
    let store = new RunStore(base, "smtp-test", { create: true });
    const config = {
      drillId: "smtp-test",
      correlationKey: "drill:smtp-test",
      mode: "LIVE_DRILL",
      environment: "drill",
      liveApproval: approval(f.env),
    };
    const provider = () =>
      createSmtpEmailProvider({
        store,
        env: f.env,
        now: f.now,
        Connection: f.Connection,
      });
    let runner = new OnCallDrill(config, {
      provider: provider(),
      persistence: store,
      auditPath: store.auditPath,
      now: f.now,
    });
    try {
      await runner.precheck();
      await runner.trigger();
      await runner.deliveryReceipt();
      if (backup) {
        f.set("2026-11-16T09:05:00.000Z");
        await runner.escalate();
      }
      f.set(backup ? "2026-11-16T09:06:00.000Z" : "2026-11-16T09:01:00.000Z");
      await runner.humanAck({
        runId: config.drillId,
        correlationKey: config.correlationKey,
        kind: "human_ack",
        actorRef: backup ? "backup-recipient" : "primary-recipient",
        recipient: backup
          ? EMAIL_PLAN.backup_recipient
          : EMAIL_PLAN.primary_recipient,
        identityConfirmed: true,
        evidenceRef: "synthetic:test-observation",
        receiptConfirmed: true,
        receiptAtUtc: f.now(),
        acknowledgedAtUtc: f.now(),
      });
      store.close();
      store = new RunStore(base, "smtp-test");
      runner = await OnCallDrill.resume(config, {
        provider: provider(),
        persistence: store,
        now: f.now,
      });
      await runner.resolve(config.correlationKey);
      await runner.resolveReceipt();
      await runner.finalize();
      assert.equal(
        runner.evidence.ack_path,
        backup ? "backup_ack_after_escalation" : "primary_ack",
      );
      assert.equal(runner.evidence.result, "PASS");
      assert.equal(
        f.events.filter((e) => e.kind === "send").length,
        backup ? 3 : 2,
      );
    } finally {
      store.close();
    }
  });
}
