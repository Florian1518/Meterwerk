// Run 4: isolated synthetic fixtures and injected mock requests only.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { plannedFixture } from "./helpers/oncall-planned-fixture.mjs";
import { RunStore } from "../scripts/oncall-run-store.mjs";
import {
  readOperatorStatus,
  runOperatorAction,
  safeOperatorError,
  validateOperatorApproval,
} from "../scripts/oncall-resend-operator-cli.mjs";
import { RESEND_FOURTH_DRILL as PLAN } from "../scripts/oncall-resend-prepared-drill.mjs";
import { EMAIL_PLAN } from "../scripts/oncall-email-provider.mjs";

const envFor = (send = "true") => ({
  ONCALL_EMAIL_PROVIDER: "resend",
  ONCALL_RESEND_API_KEY: "re_synthetic_operator_test_key",
  ONCALL_EMAIL_FROM: EMAIL_PLAN.email_from,
  ONCALL_EMAIL_PRIMARY: EMAIL_PLAN.primary_recipient,
  ONCALL_EMAIL_BACKUP: EMAIL_PLAN.backup_recipient,
  ONCALL_EMAIL_SEND: send,
});
test("operator CLI exposes only the safe TIMEOUT_UNKNOWN code", () => {
  assert.equal(
    safeOperatorError(new Error("TIMEOUT_UNKNOWN")),
    "TIMEOUT_UNKNOWN",
  );
  assert.equal(
    safeOperatorError(new Error("secret token details")),
    "OPERATOR_COMMAND_FAILED",
  );
});
function fixture(t, send = "true") {
  const root = plannedFixture(t, envFor(send), PLAN);
  let at = PLAN.window_start;
  const requests = [];
  const answers = [];
  const questions = [];
  const io = {
    question: async (label) => {
      questions.push(label);
      return answers.shift() ?? "";
    },
    close() {},
  };
  const options = {
    root,
    env: envFor(send),
    now: () => at,
    io,
    request: async (_url, request) => {
      requests.push(JSON.parse(request.body));
      return Response.json({
        id: `00000000-0000-4000-8000-${String(requests.length).padStart(12, "0")}`,
      });
    },
  };
  return {
    options,
    requests,
    answers,
    questions,
    set(ms) {
      at = new Date(Date.parse(PLAN.window_start) + ms).toISOString();
    },
    ack(actor) {
      answers.push(
        `ACK ${PLAN.drill_id}`,
        "ja",
        PLAN.correlation_key,
        at,
        at,
        `synthetic:operator-test:${actor}`,
        ...(actor === "backup-recipient" ? [PLAN.drill_id] : []),
      );
    },
  };
}

test("operator status reads the prepared run without changing its state", (t) => {
  const f = fixture(t, "false");
  const secret = "re_synthetic_operator_test_never_print_this";
  const status = readOperatorStatus(PLAN.drill_id, {
    root: f.options.root,
    env: { ONCALL_EMAIL_SEND: "false", ONCALL_RESEND_API_KEY: secret },
  });
  assert.equal(status.run_id, PLAN.drill_id);
  assert.equal(status.correlation_id, PLAN.correlation_key);
  assert.equal(status.phase, "PRECHECK");
  assert.equal(status.terminal_status, "ACTIVE");
  assert.equal(status.trigger_provider_accepted, "no");
  assert.equal(status.evidence_finalized, "no");
  assert.equal(JSON.stringify(status).includes(secret), false);
});

test("approval fails before the approved window and passes inside it without sending", (t) => {
  const f = fixture(t);
  assert.throws(
    () =>
      validateOperatorApproval(PLAN.drill_id, {
        ...f.options,
        now: () => "2026-11-24T08:29:59.999Z",
      }),
    /OUTSIDE_DRILL_WINDOW/,
  );
  assert.equal(validateOperatorApproval(PLAN.drill_id, f.options).sends, false);
  assert.equal(f.requests.length, 0);
});

test("operator trigger fails closed when ONCALL_EMAIL_SEND is false", async (t) => {
  const f = fixture(t, "false");
  await assert.rejects(
    runOperatorAction("trigger", PLAN.drill_id, f.options),
    /EXPLICIT_SEND_SWITCH_REQUIRED/,
  );
  assert.equal(f.requests.length, 0);
});

test("operator rejects a duplicate trigger command after provider acceptance", async (t) => {
  const f = fixture(t);
  await runOperatorAction("trigger", PLAN.drill_id, f.options);
  await assert.rejects(
    runOperatorAction("trigger", PLAN.drill_id, f.options),
    /DUPLICATE_EMAIL/,
  );
  assert.equal(f.requests.length, 1);
});

test("operator primary ACK, resolve, and finalization reuse persisted runner state", async (t) => {
  const f = fixture(t);
  assert.equal(
    (await runOperatorAction("trigger", PLAN.drill_id, f.options)).result,
    "TRIGGER_ACCEPTED",
  );
  f.set(60_000);
  f.ack("primary-recipient");
  assert.equal(
    (await runOperatorAction("ack-primary", PLAN.drill_id, f.options)).result,
    "PRIMARY_ACK_RECORDED",
  );
  assert.equal(
    (await runOperatorAction("resolve", PLAN.drill_id, f.options)).result,
    "RESOLVE_ACCEPTED",
  );
  assert.equal(
    (await runOperatorAction("finalize", PLAN.drill_id, f.options)).result,
    "PASSED",
  );
  assert.equal(f.requests.length, 2);
  assert.deepEqual(f.requests[0].to, [PLAN.primary]);
  assert.equal(
    f.requests[0].headers["X-Meterwerk-Correlation"],
    PLAN.correlation_key,
  );
  assert.deepEqual(f.requests[1].to, [PLAN.primary]);
  assert.equal(
    f.requests[1].headers["X-Meterwerk-Correlation"],
    PLAN.correlation_key,
  );
  assert.ok(
    f.questions.some((label) =>
      label.includes("Empfangszeitpunkt der Trigger-Mail UTC (ISO 8601"),
    ),
  );
  assert.ok(
    f.questions.some((label) =>
      label.includes("Human-ACK-Zeitpunkt UTC (ISO 8601"),
    ),
  );
  assert.ok(
    f.questions.some((label) =>
      label.includes(
        "Evidence-Referenz des Human ACK (z. B. phone:mahsa:20261123T144300)",
      ),
    ),
  );
});

test("expired incomplete drill closes without sending and remains unmistakably failed", async (t) => {
  const f = fixture(t);
  await runOperatorAction("trigger", PLAN.drill_id, f.options);
  f.set(300_001);
  f.ack("primary-recipient");
  await assert.rejects(
    runOperatorAction("ack-primary", PLAN.drill_id, f.options),
    /HUMAN_ACK_LATE/,
  );
  assertActiveWithoutAck(f);
  f.set(Date.parse(PLAN.window_end) - Date.parse(PLAN.window_start) + 1);
  f.answers.push("ja");
  assert.deepEqual(
    await runOperatorAction("close-incomplete", PLAN.drill_id, f.options),
    {
      result: "INCOMPLETE",
      terminal_status: "ABORTED",
      final_result: "FAIL",
      failure_reason: "WINDOW_EXPIRED_INCOMPLETE",
      sends: false,
    },
  );
  const state = snapshot(f);
  assert.equal(state.current_phase, "HUMAN_ACK");
  assert.equal(state.terminal_status, "ABORTED");
  assert.equal(state.evidence_status, "FAIL");
  assert.equal(state.evidence.result, "FAIL");
  assert.equal(
    state.evidence.operatorClose.primaryDeliveryObservedManually,
    true,
  );
  assert.equal(state.evidence.operatorClose.triggerProviderAccepted, true);
  assert.equal(state.evidence.operatorClose.validPrimaryAckPersisted, false);
  assert.equal(state.evidence.operatorClose.escalationPerformed, false);
  assert.equal(state.evidence.operatorClose.backupAckPersisted, false);
  assert.equal(state.evidence.operatorClose.resolvePersisted, false);
  assert.equal(state.evidence.operatorClose.noSendAfterWindowClose, true);
  assert.equal(state.evidence.operatorClose.drillSuccessEvidence, false);
  assert.equal(
    state.evidence.humanEvents.some((event) => event.event === "ACK"),
    false,
  );
  assert.equal(f.requests.length, 1);
  const audit = readFileSync(
    join(f.options.root, PLAN.drill_id, "audit.jsonl"),
    "utf8",
  );
  assert.match(audit, /"type":"DRILL_INCOMPLETE_CLOSED"/);
  assert.match(audit, /"reason":"WINDOW_EXPIRED_NO_VALID_ACK"/);
});

test("incomplete close is blocked inside window, after completion, on repeat, and for later actions", async (t) => {
  const f = fixture(t);
  await runOperatorAction("trigger", PLAN.drill_id, f.options);
  f.answers.push("ja");
  await assert.rejects(
    runOperatorAction("close-incomplete", PLAN.drill_id, f.options),
    /DRILL_WINDOW_ACTIVE/,
  );
  f.answers.length = 0;
  f.set(60_000);
  f.ack("primary-recipient");
  await runOperatorAction("ack-primary", PLAN.drill_id, f.options);
  await runOperatorAction("resolve", PLAN.drill_id, f.options);
  await runOperatorAction("finalize", PLAN.drill_id, f.options);
  f.set(Date.parse(PLAN.window_end) - Date.parse(PLAN.window_start) + 1);
  await assert.rejects(
    runOperatorAction("close-incomplete", PLAN.drill_id, f.options),
    /RUN_TERMINAL/,
  );
  assert.equal(f.requests.length, 2);
});

test("closed incomplete run rejects repeated close and all sending or resolution actions", async (t) => {
  const f = fixture(t);
  await runOperatorAction("trigger", PLAN.drill_id, f.options);
  f.set(Date.parse(PLAN.window_end) - Date.parse(PLAN.window_start) + 1);
  f.answers.push("ja");
  await runOperatorAction("close-incomplete", PLAN.drill_id, f.options);
  for (const command of [
    "close-incomplete",
    "trigger",
    "escalate",
    "resolve",
  ]) {
    await assert.rejects(
      runOperatorAction(command, PLAN.drill_id, f.options),
      /RUN_TERMINAL/,
    );
  }
  assert.equal(f.requests.length, 1);
});

test("incomplete close requires explicit operator confirmation without changing state", async (t) => {
  const f = fixture(t);
  await runOperatorAction("trigger", PLAN.drill_id, f.options);
  f.set(Date.parse(PLAN.window_end) - Date.parse(PLAN.window_start) + 1);
  const before = snapshot(f);
  f.answers.push("nein");
  await assert.rejects(
    runOperatorAction("close-incomplete", PLAN.drill_id, f.options),
    /OPERATOR_CONFIRMATION_REQUIRED/,
  );
  assert.deepEqual(snapshot(f), before);
  assert.equal(f.requests.length, 1);
});

test("incomplete close stays fail closed on state tampering", async (t) => {
  const f = fixture(t);
  await runOperatorAction("trigger", PLAN.drill_id, f.options);
  const dir = join(f.options.root, PLAN.drill_id, "checkpoints");
  const path = join(dir, readdirSync(dir).sort().at(-1));
  const original = readFileSync(path, "utf8");
  writeFileSync(path, original.replace("HUMAN_ACK", "RESOLVE"));
  f.set(Date.parse(PLAN.window_end) - Date.parse(PLAN.window_start) + 1);
  f.answers.push("ja");
  await assert.rejects(
    runOperatorAction("close-incomplete", PLAN.drill_id, f.options),
    /STATE_/,
  );
  assert.equal(f.requests.length, 1);
});

test("operator escalation then backup ACK resolves and finalizes the same run", async (t) => {
  const f = fixture(t);
  await runOperatorAction("trigger", PLAN.drill_id, f.options);
  f.set(299_999);
  await assert.rejects(
    runOperatorAction("escalate", PLAN.drill_id, f.options),
    /ACK_DEADLINE_NOT_REACHED/,
  );
  f.set(300_001);
  f.ack("primary-recipient");
  const before = snapshot(f);
  await assert.rejects(
    runOperatorAction("ack-primary", PLAN.drill_id, f.options),
    /HUMAN_ACK_LATE/,
  );
  assertAckStateUnchanged(snapshot(f), before);
  assertActiveWithoutAck(f);
  assert.equal(
    (await runOperatorAction("escalate", PLAN.drill_id, f.options)).result,
    "ESCALATION_ACCEPTED",
  );
  await assert.rejects(
    runOperatorAction("escalate", PLAN.drill_id, f.options),
    /DUPLICATE_EMAIL/,
  );
  f.set(360_000);
  f.ack("backup-recipient");
  assert.equal(
    (await runOperatorAction("ack-backup", PLAN.drill_id, f.options)).result,
    "BACKUP_ACK_RECORDED",
  );
  await runOperatorAction("resolve", PLAN.drill_id, f.options);
  await assert.rejects(
    runOperatorAction("resolve", PLAN.drill_id, f.options),
    /INVALID_TRANSITION/,
  );
  assert.equal(
    (await runOperatorAction("finalize", PLAN.drill_id, f.options)).result,
    "PASSED",
  );
  assert.equal(f.requests.length, 3);
  assert.deepEqual(f.requests[0].to, [PLAN.primary]);
  assert.deepEqual(f.requests[1].to, [PLAN.backup]);
  assert.equal(
    f.requests[1].headers["X-Meterwerk-Correlation"],
    PLAN.correlation_key,
  );
  assert.deepEqual(f.requests[2].to, [PLAN.primary]);
  assert.equal(
    f.requests[2].headers["X-Meterwerk-Correlation"],
    PLAN.correlation_key,
  );
});

test("operator rejects a backup ACK when escalation has not occurred", async (t) => {
  const f = fixture(t);
  await runOperatorAction("trigger", PLAN.drill_id, f.options);
  f.set(300_000);
  f.ack("backup-recipient");
  await assert.rejects(
    runOperatorAction("ack-backup", PLAN.drill_id, f.options),
    /HUMAN_ACK_INVALID/,
  );
  assert.equal(f.requests.length, 1);
});

function snapshot(f) {
  const store = new RunStore(f.options.root, PLAN.drill_id, { readOnly: true });
  try {
    return store.load().state;
  } finally {
    store.close();
  }
}
function assertActiveWithoutAck(f) {
  const status = readOperatorStatus(PLAN.drill_id, f.options);
  assert.equal(status.phase, "HUMAN_ACK");
  assert.equal(status.terminal_status, "ACTIVE");
  assert.equal(status.primary_ack, "no");
  assert.equal(status.escalation_provider_accepted, "no");
  assert.equal(status.final_result, "NOT_EXECUTED");
  assert.deepEqual(snapshot(f).evidence.humanEvents, []);
}
for (const [label, answers, error] of [
  ["wrong text", ["ACK wrong-run"], /HUMAN_ACK_TEXT_MISMATCH/],
  ["empty input", [""], /HUMAN_ACK_TEXT_MISMATCH/],
  [
    "identity denied",
    [`ACK ${PLAN.drill_id}`, "nein"],
    /HUMAN_IDENTITY_UNCONFIRMED/,
  ],
  [
    "wrong correlation",
    [`ACK ${PLAN.drill_id}`, "ja", "drill:wrong"],
    /CORRELATION_MISMATCH/,
  ],
  [
    "empty timestamp",
    [`ACK ${PLAN.drill_id}`, "ja", PLAN.correlation_key, "", "", ""],
    /HUMAN_ACK_INVALID/,
  ],
])
  test(`operator validation is recoverable: ${label}`, async (t) => {
    const f = fixture(t);
    await runOperatorAction("trigger", PLAN.drill_id, f.options);
    const before = snapshot(f);
    f.answers.push(...answers);
    await assert.rejects(
      runOperatorAction("ack-primary", PLAN.drill_id, f.options),
      error,
    );
    assertActiveWithoutAck(f);
    assertAckStateUnchanged(snapshot(f), before);
    f.set(60_000);
    f.ack("primary-recipient");
    assert.equal(
      (await runOperatorAction("ack-primary", PLAN.drill_id, f.options)).result,
      "PRIMARY_ACK_RECORDED",
    );
    assert.equal(f.requests.length, 1);
  });

test("operator state tampering stays fail closed and cannot send", async (t) => {
  const f = fixture(t);
  await runOperatorAction("trigger", PLAN.drill_id, f.options);
  const dir = join(f.options.root, PLAN.drill_id, "checkpoints");
  const path = join(dir, readdirSync(dir).sort().at(-1));
  const original = readFileSync(path, "utf8");
  writeFileSync(path, original.replace("HUMAN_ACK", "RESOLVE"));
  f.set(360_000);
  await assert.rejects(
    runOperatorAction("escalate", PLAN.drill_id, f.options),
    /STATE_/,
  );
  assert.equal(f.requests.length, 1);
  assert.equal(
    readFileSync(path, "utf8"),
    original.replace("HUMAN_ACK", "RESOLVE"),
  );
});

function assertAckStateUnchanged(after, before) {
  // Resuming a command appends its own checkpoint and resume audit metadata.
  for (const key of [
    "current_phase",
    "phase_status",
    "terminal_status",
    "evidence_status",
    "failure_reason",
    "timestamps",
  ])
    assert.deepEqual(after[key], before[key]);
  for (const key of [
    "humanEvents",
    "errors",
    "phases",
    "dispatchEvents",
    "receiptEvents",
  ])
    assert.deepEqual(after.evidence[key], before.evidence[key]);
}

test("Run 4 TIMEOUT_UNKNOWN is ambiguous, terminal and never retried", async (t) => {
  const f = fixture(t);
  let calls = 0;
  f.options.request = async (_url, { signal }) => {
    calls++;
    return new Promise((_, reject) =>
      signal.addEventListener(
        "abort",
        () => reject(new Error("synthetic timeout")),
        { once: true },
      ),
    );
  };
  await assert.rejects(
    runOperatorAction("trigger", PLAN.drill_id, f.options),
    /TIMEOUT_UNKNOWN/,
  );
  const state = snapshot(f);
  assert.equal(state.terminal_status, "ABORTED");
  assert.equal(state.evidence_status, "FAIL");
  assert.equal(
    state.evidence.email.transportEvents[0].ambiguity_state,
    "OPERATOR_REVIEW_REQUIRED",
  );
  await assert.rejects(
    runOperatorAction("trigger", PLAN.drill_id, f.options),
    /RUN_TERMINAL/,
  );
  assert.equal(calls, 1);
});

test("Run 4 window cannot authorize Runs 1?3 or foreign correlations", async (t) => {
  const { assertResendGate } =
    await import("../scripts/oncall-resend-config.mjs");
  const { RESEND_PREPARED_DRILLS } =
    await import("../scripts/oncall-resend-prepared-drill.mjs");
  const { RESEND_PLANNED_DRILL } =
    await import("../scripts/oncall-resend-planned-drill.mjs");
  const f = fixture(t);
  const state = snapshot(f);
  const plans = [RESEND_PLANNED_DRILL, ...RESEND_PREPARED_DRILLS];
  assert.equal(new Set(plans.map((p) => p.drill_id)).size, 4);
  assert.equal(new Set(plans.map((p) => p.correlation_key)).size, 4);
  const gate = (state) =>
    assertResendGate({
      state,
      config: PLAN,
      env: f.options.env,
      now: PLAN.window_start,
    });
  assert.equal(gate(state), true);
  for (const old of plans.filter((p) => p.drill_id !== PLAN.drill_id)) {
    assert.throws(() =>
      gate({
        ...state,
        run_id: old.drill_id,
        drill_id: old.drill_id,
        correlation_key: old.correlation_key,
      }),
    );
    assert.throws(() =>
      gate({ ...state, correlation_key: old.correlation_key }),
    );
  }
  assert.throws(() =>
    gate({
      ...state,
      live_approval: {
        ...state.live_approval,
        window_end: "2026-11-24T10:30:00.000Z",
      },
    }),
  );
});
