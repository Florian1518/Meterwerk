import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import net from "node:net";
import dns from "node:dns";
import tls from "node:tls";
import {
  createEmailProvider,
  EMAIL_PLAN,
  assertEmailLiveGate,
} from "../scripts/oncall-email-provider.mjs";
import {
  OnCallDrill,
  validateLocalEvidence,
} from "../scripts/oncall-drill.mjs";
import { RunStore } from "../scripts/oncall-run-store.mjs";
import { networkGuardStats } from "../scripts/oncall-network-guard.mjs";

test("approved addresses and derived backup independence", (t) => {
  assert.equal(EMAIL_PLAN.email_from, "alerts@alerts.meterwerk.store");
  assert.equal(EMAIL_PLAN.primary_recipient, "mahsa.serajian02@gmail.com");
  assert.equal(
    EMAIL_PLAN.backup_recipient,
    "mahsa.serajian@fesch-elektrotechnik.de",
  );
  const f = setup(t);
  assert.equal(f.reopen().emailEvidence().backup_independent, true);
  const shared = setup(t);
  shared.config.email_from = shared.config.backup_recipient;
  assert.equal(shared.reopen().emailEvidence().backup_independent, false);
});

function setup(t) {
  const directory = mkdtempSync(join(tmpdir(), "email-drill-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  let at = EMAIL_PLAN.window_start;
  const config = {
    ...EMAIL_PLAN,
    drillId: "email-test",
    correlationKey: "drill:email-test",
  };
  const options = { directory: join(directory, "capture"), now: () => at };
  const reopen = () => createEmailProvider(config, options);
  const payload = (action) => ({
    eventAction: action,
    correlationId: config.correlationKey,
    timestamp: at,
  });
  const ack = () => ({
    kind: "synthetic_human_ack",
    recipient: config.primary_recipient,
    correlationKey: config.correlationKey,
    timestamp: at,
    evidenceRef: "local:ack",
  });
  return {
    directory,
    config,
    options,
    reopen,
    payload,
    ack,
    set: (value) => {
      at = value;
    },
  };
}

test("trigger/resolve templates, correlation, evidence and duplicate prevention survive reopen", (t) => {
  const f = setup(t);
  let p = f.reopen();
  const trigger = p.trigger(f.payload("trigger"));
  for (const text of [
    "TEST / DRILL",
    "KEINE ECHTE STÖRUNG",
    "email-test",
    "Environment: synthetic",
    "drill:email-test",
    "Severity: critical",
    "UTC:",
    "Europe/Berlin",
    "Bitte innerhalb von 5 Minuten mit ACK email-test antworten.",
  ])
    assert.ok(trigger.body.includes(text), text);
  p = f.reopen();
  assert.throws(() => p.trigger(f.payload("trigger")), /DUPLICATE/);
  f.set("2026-11-16T09:04:00.000Z");
  p.recordPrimaryAck(f.ack());
  f.set("2026-11-16T09:05:00.000Z");
  assert.equal(p.escalate(), null);
  const resolve = p.resolve(f.payload("resolve"));
  assert.equal(resolve.correlationId, trigger.correlationId);
  assert.match(resolve.subject, /TEST\/DRILL RESOLVED/);
  p = f.reopen();
  assert.throws(() => p.resolve(f.payload("resolve")), /DUPLICATE/);
  const e = p.emailEvidence();
  assert.equal(e.escalation_required, false);
  assert.equal(e.primary_ack_timestamp, "2026-11-16T09:04:00.000Z");
  assert.equal(e.resolve_message_id, resolve.provider_message_id);
  assert.equal(e.backup_independent, true);
});

test("missing and late primary ACK require escalation at exactly five minutes, durable before/after escalation", (t) => {
  const f = setup(t);
  f.reopen().trigger(f.payload("trigger"));
  f.set("2026-11-16T09:04:59.999Z");
  assert.throws(() => f.reopen().escalate(), /ACK_DEADLINE_NOT_REACHED/);
  f.set("2026-11-16T09:05:00.000Z");
  let p = f.reopen();
  assert.equal(p.emailEvidence().escalation_required, true);
  const escalation = p.escalate();
  assert.equal(escalation.to, EMAIL_PLAN.backup_recipient);
  p = f.reopen();
  assert.throws(() => p.escalate(), /DUPLICATE/);
  f.set("2026-11-16T09:06:00.000Z");
  p.recordPrimaryAck(f.ack());
  assert.equal(p.emailEvidence().escalation_required, true);
  assert.equal(
    p.emailEvidence().escalation_message_id,
    escalation.provider_message_id,
  );
  p.resolve(f.payload("resolve"));
  assert.equal(
    f.reopen().emailEvidence().resolve_timestamp,
    "2026-11-16T09:06:00.000Z",
  );
});

test("wrong recipients, correlation, human kind, future ACK, changed binding, invalid mode rejected", (t) => {
  const f = setup(t),
    p = f.reopen();
  assert.throws(
    () =>
      p.trigger({
        ...f.payload("trigger"),
        recipient: "wrong@example.invalid",
      }),
    /RECIPIENT_REJECTED/,
  );
  assert.throws(
    () => p.trigger({ ...f.payload("trigger"), correlationId: "other" }),
    /CORRELATION_MISMATCH/,
  );
  p.trigger(f.payload("trigger"));
  assert.throws(
    () =>
      p.recordPrimaryAck({
        ...f.ack(),
        recipient: EMAIL_PLAN.backup_recipient,
      }),
    /RECIPIENT_REJECTED/,
  );
  assert.throws(() => p.recordPrimaryAck({ ...f.ack(), kind: "human_ack" }));
  assert.throws(
    () =>
      p.recordPrimaryAck({ ...f.ack(), timestamp: "2026-11-16T09:01:00.000Z" }),
    /HUMAN_ACK_INVALID/,
  );
  assert.throws(
    () =>
      createEmailProvider(
        { ...f.config, primary_recipient: "other@example.invalid" },
        f.options,
      ),
    /EMAIL_BINDING_CHANGED/,
  );
  assert.throws(
    () => createEmailProvider(f.config, { ...f.options, mode: "LIVE" }),
    /LIVE_APPROVAL_REQUIRED/,
  );
});

test("live gate requires approval, configuration, credentials, window and switch and still refuses live", (t) => {
  const f = setup(t);
  const config = { liveApproval: true, email: f.config, confirmedWindow: true };
  const env = {
    ONCALL_EMAIL_PROVIDER: "future",
    ONCALL_EMAIL_ENDPOINT: "https://example.invalid",
    ONCALL_EMAIL_API_TOKEN: "synthetic-test-only",
    ONCALL_EMAIL_SEND: "YES",
  };
  assert.throws(() => assertEmailLiveGate(), /LIVE_APPROVAL_REQUIRED/);
  assert.throws(() => assertEmailLiveGate(config), /PROVIDER_UNCONFIGURED/);
  assert.throws(
    () => assertEmailLiveGate(config, { ...env, ONCALL_EMAIL_API_TOKEN: "" }),
    /EMAIL_CREDENTIALS_REQUIRED/,
  );
  assert.throws(
    () => assertEmailLiveGate({ ...config, confirmedWindow: false }, env),
    /CONFIRMED_WINDOW_REQUIRED/,
  );
  assert.throws(
    () => assertEmailLiveGate(config, { ...env, ONCALL_EMAIL_SEND: "" }),
    /EXPLICIT_SEND_SWITCH_REQUIRED/,
  );
  assert.throws(
    () => assertEmailLiveGate(config, env),
    /LIVE_PROVIDER_NOT_IMPLEMENTED/,
  );
});

test("transport failure and corrupted capture fail closed without exposing transport details", (t) => {
  const f = setup(t),
    p = f.reopen();
  rmSync(f.options.directory, { recursive: true });
  assert.throws(() => p.trigger(f.payload("trigger")), /EMAIL_CAPTURE_FAILED/);
  const q = f.reopen();
  q.trigger(f.payload("trigger"));
  const path = join(f.options.directory, "email-trigger.json");
  writeFileSync(
    path,
    readFileSync(path, "utf8").replace("LOCAL_CAPTURE_ONLY", "EXTERNAL"),
  );
  assert.throws(
    () => q.getReceipt(f.config.correlationKey),
    /STATE_INTEGRITY_FAILED/,
  );
});

test("existing runner resumes before/after trigger and resolve with email provider and consistent evidence", async (t) => {
  const f = setup(t);
  let store = new RunStore(join(f.directory, "runs"), "email-test", {
    create: true,
  });
  t.after(() => {
    try {
      store.close();
    } catch {}
  });
  const config = {
    drillId: f.config.drillId,
    correlationKey: f.config.correlationKey,
    localValidation: true,
  };
  let provider = f.reopen();
  let runner = new OnCallDrill(config, {
    provider,
    persistence: store,
    auditPath: store.auditPath,
    now: f.options.now,
  });
  const resume = async () => {
    store.close();
    store = new RunStore(join(f.directory, "runs"), "email-test");
    provider = f.reopen();
    runner = await OnCallDrill.resume(config, {
      provider,
      persistence: store,
      now: f.options.now,
    });
  };
  await runner.precheck();
  await resume();
  await runner.trigger();
  await resume();
  await runner.deliveryReceipt();
  f.set("2026-11-16T09:01:00.000Z");
  provider.recordPrimaryAck(f.ack());
  await runner.humanAck({
    kind: "synthetic_human_ack",
    correlationKey: config.correlationKey,
    actorRef: "Mahsa",
    evidenceRef: "local:ack",
    receiptConfirmed: true,
    receiptAtUtc: EMAIL_PLAN.window_start,
    acknowledgedAtUtc: f.options.now(),
  });
  await resume();
  await runner.resolve(config.correlationKey);
  await resume();
  await runner.resolveReceipt();
  await runner.finalize();
  assert.equal(runner.evidence.result, "PASS");
  const forged = runner.evidence;
  forged.email.primary_ack_timestamp = null;
  assert.throws(() => validateLocalEvidence(forged), /EVIDENCE_INCOMPLETE/);
  assert.equal(
    runner.evidence.email.resolve_message_id,
    provider.emailEvidence().resolve_message_id,
  );
  assert.equal(
    runner.evidence.email.primary_ack_timestamp,
    runner.evidence.timestamps.acknowledgedAtUtc,
  );
});

test("network guard blocks external TCP, DNS, TLS and fetch without connection", async () => {
  const before = networkGuardStats();
  assert.throws(
    () => net.connect({ host: "192.0.2.1", port: 25 }),
    /OFFLINE_NETWORK_BLOCKED/,
  );
  assert.throws(
    () => dns.lookup("example.invalid", () => {}),
    /OFFLINE_NETWORK_BLOCKED/,
  );
  assert.throws(
    () => tls.connect({ host: "example.invalid", port: 465 }),
    /OFFLINE_NETWORK_BLOCKED/,
  );
  assert.throws(
    () => fetch("https://example.invalid"),
    /OFFLINE_NETWORK_BLOCKED/,
  );
  assert.equal(
    networkGuardStats().blockedConnections - before.blockedConnections,
    4,
  );
  assert.equal(
    networkGuardStats().allowedLoopbackConnections,
    before.allowedLoopbackConnections,
  );
});

test("ACK at deadline suppresses escalation and mismatched runner ACK cannot pass", (t) => {
  const f = setup(t),
    p = f.reopen();
  p.trigger(f.payload("trigger"));
  f.set("2026-11-16T09:05:00.000Z");
  p.recordPrimaryAck(f.ack());
  assert.equal(p.escalate(), null);
  assert.throws(
    () =>
      p.validatePrimaryAck({
        kind: "synthetic_human_ack",
        acknowledgedAtUtc: "2026-11-16T09:04:00.000Z",
        evidenceRef: "local:ack",
        correlationKey: f.config.correlationKey,
      }),
    /HUMAN_ACK_INVALID/,
  );
});

test("missing sender/primary/backup rejected before capture", (t) => {
  const f = setup(t);
  for (const field of ["email_from", "primary_recipient", "backup_recipient"]) {
    assert.throws(() =>
      createEmailProvider({ ...f.config, [field]: undefined }, f.options),
    );
  }
});

test("runner resumes before and after escalation without synthesizing ACK", async (t) => {
  const f = setup(t),
    base = join(f.directory, "escalation-runs");
  let store = new RunStore(base, "email-test", { create: true });
  let p = f.reopen();
  const config = {
    drillId: f.config.drillId,
    correlationKey: f.config.correlationKey,
    localValidation: true,
  };
  let runner = new OnCallDrill(config, {
    provider: p,
    persistence: store,
    auditPath: store.auditPath,
    now: f.options.now,
  });
  const resume = async () => {
    store.close();
    store = new RunStore(base, "email-test");
    p = f.reopen();
    runner = await OnCallDrill.resume(config, {
      provider: p,
      persistence: store,
      now: f.options.now,
    });
  };
  try {
    await runner.precheck();
    await runner.trigger();
    await runner.deliveryReceipt();
    f.set("2026-11-16T09:05:00.000Z");
    await resume();
    const sent = p.escalate();
    await resume();
    assert.equal(runner.phase, "HUMAN_ACK");
    assert.equal(runner.evidence.humanEvents.length, 0);
    assert.equal(
      runner.evidence.email.escalation_message_id,
      sent.provider_message_id,
    );
    assert.equal(runner.evidence.email.escalation_required, true);
    assert.throws(() => p.escalate(), /DUPLICATE_EMAIL/);
  } finally {
    store.close();
  }
});
