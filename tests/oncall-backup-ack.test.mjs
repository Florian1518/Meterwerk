import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  OnCallDrill,
  validateDrillEvidence,
} from "../scripts/oncall-drill.mjs";
import { RunStore, validateRunState } from "../scripts/oncall-run-store.mjs";
import { EMAIL_PLAN } from "../scripts/oncall-email-provider.mjs";
import { createResendEmailProvider } from "../scripts/oncall-resend-provider.mjs";
import {
  resendBinding,
  resendConfiguration,
} from "../scripts/oncall-resend-config.mjs";

// Synthetic test fixtures exercise LIVE_DRILL gates with a mocked request only.
// No fixture ACK is an operational human acknowledgement or real drill evidence.
function fixture(t) {
  const base = mkdtempSync(join(tmpdir(), "synthetic-backup-ack-"));
  let store = new RunStore(base, "synthetic-backup-test", { create: true });
  t.after(() => {
    store.close();
    rmSync(base, { recursive: true, force: true });
  });
  const env = {
    ONCALL_EMAIL_PROVIDER: "resend",
    ONCALL_RESEND_API_KEY: "re_synthetic_test_not_a_real_key",
    ONCALL_EMAIL_FROM: EMAIL_PLAN.email_from,
    ONCALL_EMAIL_PRIMARY: EMAIL_PLAN.primary_recipient,
    ONCALL_EMAIL_BACKUP: EMAIL_PLAN.backup_recipient,
    ONCALL_EMAIL_SEND: "true",
  };
  const config = {
    drillId: "synthetic-backup-test",
    correlationKey: "drill:synthetic-backup-test",
    mode: "LIVE_DRILL",
    environment: "drill",
    liveApproval: {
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
    },
  };
  let at = EMAIL_PLAN.window_start;
  const requests = [];
  const now = () => at;
  const provider = () =>
    createResendEmailProvider({
      store,
      env,
      now,
      request: async (_url, options) => {
        requests.push(JSON.parse(options.body));
        return Response.json({
          id:
            "00000000-0000-4000-8000-" +
            String(requests.length).padStart(12, "0"),
        });
      },
    });
  let runner = new OnCallDrill(config, {
    provider: provider(),
    persistence: store,
    auditPath: store.auditPath,
    now,
  });
  return {
    get runner() {
      return runner;
    },
    get store() {
      return store;
    },
    config,
    requests,
    set(ms) {
      at = new Date(Date.parse(EMAIL_PLAN.window_start) + ms).toISOString();
    },
    ack(backup = true, patch = {}) {
      return {
        runId: config.drillId,
        correlationKey: config.correlationKey,
        kind: "human_ack",
        actorRef: backup ? "backup-recipient" : "primary-recipient",
        recipient: backup
          ? EMAIL_PLAN.backup_recipient
          : EMAIL_PLAN.primary_recipient,
        identityConfirmed: true,
        evidenceRef: "synthetic:test-human-observation",
        receiptConfirmed: true,
        receiptAtUtc: at,
        acknowledgedAtUtc: at,
        ...patch,
      };
    },
    async start() {
      await runner.precheck();
      await runner.trigger();
      await runner.deliveryReceipt();
    },
    async escalateWithoutRunnerCheckpoint() {
      await provider().escalate();
    },
    async resume() {
      store.close();
      store = new RunStore(base, config.drillId);
      runner = await OnCallDrill.resume(config, {
        provider: provider(),
        persistence: store,
        now,
      });
    },
    async finish() {
      await runner.resolve(config.correlationKey);
      await runner.resolveReceipt();
      await runner.finalize();
    },
  };
}

test("synthetic fixture: primary ACK remains normal path through Resolve", async (t) => {
  const f = fixture(t);
  await f.start();
  f.set(60000);
  await f.runner.humanAck(f.ack(false));
  await f.resume();
  await f.finish();
  const e = f.runner.evidence;
  assert.equal(e.ack_path, "primary_ack");
  assert.equal(e.primary_ack_missing, false);
  assert.equal(e.backup_escalation_sent, false);
  assert.equal(e.backup_ack_timestamp, null);
  assert.equal(e.ack_recipient, EMAIL_PLAN.primary_recipient);
  assert.equal(f.requests.length, 2);
  assert.equal(validateDrillEvidence(e), true);
});

test("synthetic fixture: escalation, backup ACK and Resolve survive every resume boundary", async (t) => {
  const f = fixture(t);
  await f.start();
  await f.resume();
  f.set(300000);
  await f.runner.escalate();
  await f.resume();
  f.set(360000);
  await f.runner.humanAck(f.ack());
  await f.resume();
  await f.finish();
  const e = f.runner.evidence;
  assert.equal(e.ack_actor, "backup-recipient");
  assert.equal(e.ack_recipient, EMAIL_PLAN.backup_recipient);
  assert.equal(e.ack_path, "backup_ack_after_escalation");
  assert.equal(e.resolve_authorized_by_ack_path, e.ack_path);
  assert.equal(e.primary_ack_missing, true);
  assert.equal(e.backup_escalation_sent, true);
  assert.equal(e.backup_ack_timestamp, e.timestamps.acknowledgedAtUtc);
  assert.equal(e.email.primary_ack_timestamp, null);
  assert.equal(validateDrillEvidence(e), true);
  assert.equal(f.requests.length, 3);
  for (const mail of f.requests)
    assert.equal(
      mail.headers["X-Meterwerk-Correlation"],
      f.config.correlationKey,
    );
  assert.equal(
    e.resolve.triggerProviderIncidentRef,
    e.resolve.resolveProviderIncidentRef,
  );
  assert.equal(f.store.load().state.terminal_status, "FINALIZED");
});

for (const [name, escalate, ms, patch] of [
  ["no escalation", false, 360000, {}],
  ["before primary deadline", false, 60000, {}],
  [
    "wrong recipient",
    true,
    360000,
    { recipient: EMAIL_PLAN.primary_recipient },
  ],
  ["wrong correlation", true, 360000, { correlationKey: "drill:foreign" }],
  ["wrong run", true, 360000, { runId: "foreign-run" }],
  ["unconfirmed identity", true, 360000, { identityConfirmed: false }],
  ["synthetic ACK in live path", true, 360000, { kind: "synthetic_human_ack" }],
  [
    "ACK predates escalation",
    true,
    360000,
    {
      receiptAtUtc: EMAIL_PLAN.window_start,
      acknowledgedAtUtc: EMAIL_PLAN.window_start,
    },
  ],
])
  test(`synthetic fixture rejects backup ACK: ${name}`, async (t) => {
    const f = fixture(t);
    await f.start();
    if (escalate) {
      f.set(300000);
      await f.runner.escalate();
    }
    f.set(ms);
    await assert.rejects(f.runner.humanAck(f.ack(true, patch)));
    assert.equal(f.requests.length, escalate ? 2 : 1);
    assert.equal(f.store.load().state.terminal_status, "ACTIVE");
    assert.deepEqual(f.runner.evidence.humanEvents, []);
  });

test("synthetic fixture: Resolve without ACK and duplicate Trigger fail closed", async (t) => {
  for (const method of ["resolve", "trigger"]) {
    const f = fixture(t);
    await f.start();
    await assert.rejects(f.runner[method](f.config.correlationKey));
    assert.equal(f.requests.length, 1);
  }
});

test("synthetic fixture: duplicate escalation cannot send twice, valid ACK can still complete", async (t) => {
  const f = fixture(t);
  await f.start();
  f.set(300000);
  await f.runner.escalate();
  await f.resume();
  await assert.rejects(f.runner.escalate());
  assert.equal(f.requests.length, 2);
  f.set(360000);
  await f.runner.humanAck(f.ack());
  await f.finish();
  assert.equal(f.requests.length, 3);
});

test("synthetic fixture: duplicate Resolve and ACK after finalized run cannot send", async (t) => {
  for (const action of ["resolve", "humanAck"]) {
    const f = fixture(t);
    await f.start();
    f.set(300000);
    await f.runner.escalate();
    f.set(360000);
    await f.runner.humanAck(f.ack());
    await f.finish();
    await assert.rejects(
      action === "resolve"
        ? f.runner.resolve(f.config.correlationKey)
        : f.runner.humanAck(f.ack()),
    );
    assert.equal(f.requests.length, 3);
    assert.equal(f.store.load().state.terminal_status, "FINALIZED");
  }
});

test("synthetic fixture: contradictory final and checkpoint ACK evidence rejected", async (t) => {
  const f = fixture(t);
  await f.start();
  f.set(300000);
  await f.runner.escalate();
  f.set(360000);
  await f.runner.humanAck(f.ack());
  await f.finish();
  for (const mutate of [
    (e) => (e.email.escalation_required = false),
    (e) => (e.email.primary_ack_timestamp = e.timestamps.acknowledgedAtUtc),
    (e) => (e.email.escalation_timestamp = null),
    (e) =>
      (e.email.transportEvents.find(
        (t) => t.classification === "escalation",
      ).transport_result = "API_REJECTED"),
    (e) =>
      (e.email.transportEvents.find(
        (t) => t.classification === "escalation",
      ).send_attempt_timestamp = EMAIL_PLAN.window_start),
    (e) => (e.ack_path = "primary_ack"),
    (e) => (e.ack_actor = "primary-recipient"),
    (e) => (e.ack_recipient = EMAIL_PLAN.primary_recipient),
    (e) => (e.primary_ack_missing = false),
    (e) => (e.backup_escalation_sent = false),
    (e) => (e.backup_ack_timestamp = null),
    (e) => (e.resolve_authorized_by_ack_path = "primary_ack"),
    (e) =>
      (e.email.transportEvents = e.email.transportEvents.filter(
        (t) => t.classification !== "escalation",
      )),
    (e) =>
      (e.email.transportEvents.find(
        (t) => t.classification === "escalation",
      ).recipient = "foreign@example.invalid"),
    (e) =>
      (e.email.transportEvents.find(
        (t) => t.classification === "escalation",
      ).correlation_key = "foreign"),
    (e) =>
      (e.humanEvents.find((h) => h.event === "ACK").identityConfirmed = false),
  ]) {
    const e = structuredClone(f.runner.evidence);
    mutate(e);
    assert.throws(() => validateDrillEvidence(e));
    const state = f.store.load().state;
    mutate(state.evidence);
    assert.throws(() => validateRunState(state));
  }
});

test("synthetic fixture: resume recovers backup ACK audit before checkpoint without sending", async (t) => {
  const f = fixture(t);
  await f.start();
  f.set(300000);
  await f.runner.escalate();
  f.set(360000);
  const state = f.store.load().state;
  state.phase_status = "STARTED";
  f.store.save(state);
  const ack = f.ack();
  appendFileSync(
    f.store.auditPath,
    JSON.stringify({
      type: "DRILL_HUMAN_ACK",
      runId: f.config.drillId,
      correlationId: f.config.correlationKey,
      ...ack,
    }) + "\n",
  );
  await f.resume();
  assert.equal(f.runner.phase, "RESOLVE");
  assert.equal(f.requests.length, 2);
  assert.equal(f.runner.evidence.ack_path, "backup_ack_after_escalation");
  await f.finish();
  assert.equal(f.requests.length, 3);
});

test("synthetic fixture: second Resolve before finalization cannot dispatch again", async (t) => {
  const f = fixture(t);
  await f.start();
  f.set(300000);
  await f.runner.escalate();
  f.set(360000);
  await f.runner.humanAck(f.ack());
  await f.runner.resolve(f.config.correlationKey);
  await assert.rejects(f.runner.resolve(f.config.correlationKey));
  assert.equal(f.requests.length, 3);
});

test("synthetic fixture: durable escalation survives interruption before runner checkpoint", async (t) => {
  const f = fixture(t);
  await f.start();
  f.set(300000);
  await f.escalateWithoutRunnerCheckpoint();
  assert.equal(f.store.load().state.evidence.email.escalation_message_id, null);
  await f.resume();
  assert.ok(f.runner.evidence.email.escalation_message_id);
  await assert.rejects(f.runner.escalate());
  assert.equal(f.requests.length, 2);
  f.set(360000);
  await f.runner.humanAck(f.ack());
  await f.finish();
  assert.equal(f.requests.length, 3);
});
