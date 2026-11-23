import assert from "node:assert/strict";
import test from "node:test";
import {
  mkdtempSync,
  rmSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import {
  prepareResendRun,
  bindApprovedWindow,
} from "../scripts/oncall-resend-prepare.mjs";
import { RESEND_PREPARED_DRILL as plan } from "../scripts/oncall-resend-prepared-drill.mjs";
import { RESEND_PLANNED_DRILL as oldPlan } from "../scripts/oncall-resend-planned-drill.mjs";
import { RunStore, validateRunState } from "../scripts/oncall-run-store.mjs";
import { OnCallDrill } from "../scripts/oncall-drill.mjs";
import { createResendEmailProvider } from "../scripts/oncall-resend-provider.mjs";
import { assertResendGate } from "../scripts/oncall-resend-config.mjs";
import {
  readOperatorStatus,
  runOperatorAction,
  validateOperatorApproval,
} from "../scripts/oncall-resend-operator-cli.mjs";
import { plannedFixture } from "./helpers/oncall-planned-fixture.mjs";
import { EMAIL_PLAN } from "../scripts/oncall-email-provider.mjs";

const env = { ONCALL_EMAIL_SEND: "false", ONCALL_EMAIL_PROVIDER: "resend" };
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "unapproved-resend-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  prepareResendRun({ root, env });
  return root;
}
function load(root) {
  const store = new RunStore(root, plan.drill_id, { readOnly: true });
  try {
    return store.load().state;
  } finally {
    store.close();
  }
}
function fingerprint(directory) {
  return readdirSync(directory, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory()
        ? fingerprint(path)
        : [
            [
              path,
              createHash("sha256").update(readFileSync(path)).digest("hex"),
            ],
          ];
    });
}

test("fresh IDs and status describe an unapproved, unexecuted preparation", (t) => {
  const root = fixture(t);
  assert.notEqual(plan.drill_id, oldPlan.drill_id);
  assert.notEqual(plan.correlation_key, oldPlan.correlation_key);
  const before = fingerprint(root);
  const status = readOperatorStatus(plan.drill_id, { root, env });
  assert.equal(status.drill_id, plan.drill_id);
  assert.equal(status.preparation_status, "PREPARED");
  assert.equal(status.phase, "PRECHECK");
  assert.equal(status.phase_status, "IDLE");
  assert.equal(status.terminal_status, "ACTIVE");
  assert.equal(status.final_result, "NOT_EXECUTED");
  assert.equal(status.window_start_utc, null);
  assert.equal(status.window_end_utc, null);
  assert.equal(status.send_approved, false);
  assert.equal(status.window_confirmed, false);
  assert.equal(status.oncall_email_send, "false");
  assert.deepEqual(fingerprint(root), before);
  assert.throws(() => prepareResendRun({ root, env }), /RUN_ALREADY_EXISTS/);
  assert.deepEqual(fingerprint(root), before);
});

test("resume needs no key and never executes the unapproved preparation", async (t) => {
  const root = fixture(t);
  let requests = 0;
  const result = await runOperatorAction("resume", plan.drill_id, {
    root,
    env,
    io: { close() {} },
    request: () => {
      requests++;
      throw new Error("NO_NETWORK");
    },
  });
  assert.equal(result.result, "RESUMED");
  assert.equal(result.preparation_status, "PREPARED");
  const state = load(root);
  assert.equal(state.resume_count, 1);
  assert.equal(state.current_phase, "PRECHECK");
  assert.equal(state.evidence_status, "NOT_EXECUTED");
  assert.equal(state.live_approval.window_confirmed, false);
  assert.deepEqual(state.evidence.email.transportEvents, []);
  assert.equal(requests, 0);
});

test("all execution commands and approval stay blocked, even with a send=true test object", async (t) => {
  const root = fixture(t);
  const before = fingerprint(root);
  for (const send of ["false", "true"]) {
    const options = {
      root,
      env: { ...env, ONCALL_EMAIL_SEND: send },
      io: { close() {} },
    };
    assert.throws(
      () => validateOperatorApproval(plan.drill_id, options),
      /LIVE_APPROVAL_REQUIRED/,
    );
    for (const command of [
      "trigger",
      "ack-primary",
      "escalate",
      "ack-backup",
      "resolve",
      "finalize",
    ])
      await assert.rejects(
        runOperatorAction(command, plan.drill_id, options),
        /LIVE_APPROVAL_REQUIRED/,
      );
  }
  assert.deepEqual(fingerprint(root), before);
  assert.throws(
    () => prepareResendRun({ root, env: { ONCALL_EMAIL_SEND: "true" } }),
    /PREPARATION_REQUIRES_SEND_FALSE/,
  );
});

test("direct runner precheck cannot terminalize or execute a preparation", async (t) => {
  const root = fixture(t);
  const store = new RunStore(root, plan.drill_id);
  try {
    const provider = createResendEmailProvider({ store, env });
    const runner = await OnCallDrill.resume(
      {
        drillId: plan.drill_id,
        correlationKey: plan.correlation_key,
        mode: "LIVE_DRILL",
        environment: "drill",
      },
      { provider, persistence: store },
    );
    const before = store.load().state;
    await assert.rejects(runner.precheck(), /LIVE_APPROVAL_REQUIRED/);
    assert.deepEqual(store.load().state, before);
  } finally {
    store.close();
  }
});

test("prepared schema rejects partial approval and contradictory execution evidence", (t) => {
  const root = fixture(t);
  const state = load(root);
  for (const patch of [
    { send_approved: true },
    { window_confirmed: true },
    { window_start: oldPlan.window_start },
    { window_end: oldPlan.window_end },
  ])
    assert.throws(
      () =>
        validateRunState({
          ...state,
          live_approval: { ...state.live_approval, ...patch },
        }),
      /STATE_SCHEMA_INVALID/,
    );
  for (const mutate of [
    (s) => {
      s.phase_status = "STARTED";
    },
    (s) => {
      s.evidence.dispatchEvents.push({});
    },
    (s) => {
      s.evidence.email.transportEvents.push({});
    },
    (s) => {
      s.evidence.executionStatus = "RUNNING";
    },
  ]) {
    const candidate = structuredClone(state);
    mutate(candidate);
    assert.throws(() => validateRunState(candidate), /STATE_EVIDENCE_INVALID/);
  }
  const forged = structuredClone(state);
  Object.assign(forged.live_approval, {
    send_approved: true,
    window_confirmed: true,
    window_start: oldPlan.window_start,
    window_end: oldPlan.window_end,
  });
  assert.throws(
    () =>
      assertResendGate({
        config: plan,
        env: { ONCALL_EMAIL_SEND: "true" },
        state: forged,
        now: oldPlan.window_start,
      }),
    /PLANNED_DRILL_BINDING_MISMATCH/,
  );
});

test("tampered preparation cannot resume and is never silently repaired", async (t) => {
  const root = fixture(t);
  const file = join(root, plan.drill_id, "checkpoints", "00000001.json");
  writeFileSync(
    file,
    readFileSync(file, "utf8").replace(
      plan.correlation_key,
      oldPlan.correlation_key,
    ),
  );
  const before = fingerprint(root);
  assert.throws(
    () => readOperatorStatus(plan.drill_id, { root, env }),
    /STATE_/,
  );
  await assert.rejects(
    runOperatorAction("resume", plan.drill_id, {
      root,
      env,
      io: { close() {} },
    }),
    /STATE_/,
  );
  assert.deepEqual(fingerprint(root), before);
});

test("old and new runs stay separate even within one synthetic test directory", async (t) => {
  const root = plannedFixture(t, {
    ...env,
    ONCALL_RESEND_API_KEY: "re_synthetic_separation_test_key",
    ONCALL_EMAIL_FROM: oldPlan.from,
    ONCALL_EMAIL_PRIMARY: oldPlan.primary,
    ONCALL_EMAIL_BACKUP: oldPlan.backup,
  });
  const before = fingerprint(join(root, oldPlan.drill_id));
  prepareResendRun({ root, env });
  await runOperatorAction("resume", plan.drill_id, {
    root,
    env,
    io: { close() {} },
  });
  assert.deepEqual(fingerprint(join(root, oldPlan.drill_id)), before);
  assert.equal(
    readOperatorStatus(oldPlan.drill_id, { root, env }).correlation_id,
    oldPlan.correlation_key,
  );
  assert.equal(
    readOperatorStatus(plan.drill_id, { root, env }).correlation_id,
    plan.correlation_key,
  );
  const store = new RunStore(root, plan.drill_id, { readOnly: true });
  try {
    assert.throws(
      () => store.load({ correlation_key: oldPlan.correlation_key }),
      /RESUME_BINDING_MISMATCH/,
    );
  } finally {
    store.close();
  }
});

test("approved window binds only this prepared run and supports gated recovery flow", async (t) => {
  const root = fixture(t);
  const approved = bindApprovedWindow({
    root,
    env,
    now: () => "2026-11-23T10:00:00.000Z",
  });
  assert.equal(approved.run_id, plan.drill_id);
  assert.equal(approved.correlation_key, plan.correlation_key);
  assert.equal(approved.current_phase, "PRECHECK");
  assert.equal(approved.phase_status, "IDLE");
  assert.equal(approved.terminal_status, "ACTIVE");
  assert.equal(approved.evidence_status, "NOT_EXECUTED");
  assert.equal(approved.live_approval.window_start, plan.window_start);
  assert.equal(approved.live_approval.window_end, plan.window_end);
  assert.throws(
    () => bindApprovedWindow({ root, env }),
    /PREPARED_RUN_BINDING_REJECTED/,
  );

  const status = readOperatorStatus(plan.drill_id, { root, env });
  assert.equal(status.preparation_status, "APPROVED");
  assert.equal(status.phase, "PRECHECK");
  assert.equal(status.terminal_status, "ACTIVE");
  assert.equal(status.final_result, "NOT_EXECUTED");
  const beforeStartEnv = {
    ...env,
    ONCALL_EMAIL_SEND: "true",
    ONCALL_RESEND_API_KEY: "re_synthetic_approved_window_test_key",
    ONCALL_EMAIL_FROM: EMAIL_PLAN.email_from,
    ONCALL_EMAIL_PRIMARY: EMAIL_PLAN.primary_recipient,
    ONCALL_EMAIL_BACKUP: EMAIL_PLAN.backup_recipient,
  };
  let now = "2026-11-23T11:59:59.999Z";
  const answers = [];
  let sends = 0;
  const options = {
    root,
    env: beforeStartEnv,
    now: () => now,
    io: { question: async () => answers.shift() ?? "", close() {} },
    request: async () => {
      sends++;
      return Response.json({
        id: `00000000-0000-4000-8000-${String(sends).padStart(12, "0")}`,
      });
    },
  };
  assert.throws(
    () => validateOperatorApproval(plan.drill_id, options),
    /OUTSIDE_DRILL_WINDOW/,
  );
  await assert.rejects(
    runOperatorAction("trigger", plan.drill_id, options),
    /OUTSIDE_DRILL_WINDOW/,
  );
  assert.equal(sends, 0);
  assert.equal(
    readOperatorStatus(plan.drill_id, { root, env }).phase,
    "PRECHECK",
  );

  const resumed = await runOperatorAction("resume", plan.drill_id, options);
  assert.equal(resumed.result, "RESUMED");
  now = plan.window_start;
  await runOperatorAction("trigger", plan.drill_id, options);
  now = "2026-11-23T12:06:00.000Z";
  answers.push(
    `ACK ${plan.drill_id}`,
    "ja",
    plan.correlation_key,
    "2026-11-23T12:00:10.000Z",
    now,
    "synthetic:late-primary",
  );
  await assert.rejects(
    runOperatorAction("ack-primary", plan.drill_id, options),
    /HUMAN_ACK_LATE/,
  );
  const afterLateAck = readOperatorStatus(plan.drill_id, { root, env });
  assert.equal(afterLateAck.phase, "HUMAN_ACK");
  assert.equal(afterLateAck.terminal_status, "ACTIVE");
  assert.equal(afterLateAck.primary_ack, "no");
  assert.equal(afterLateAck.escalation_provider_accepted, "no");
  assert.equal(afterLateAck.final_result, "NOT_EXECUTED");
  assert.equal(
    (await runOperatorAction("escalate", plan.drill_id, options)).result,
    "ESCALATION_ACCEPTED",
  );
  now = "2026-11-23T12:07:00.000Z";
  answers.push(
    `ACK ${plan.drill_id}`,
    "ja",
    plan.correlation_key,
    now,
    now,
    "synthetic:backup-ack",
    plan.drill_id,
  );
  assert.equal(
    (await runOperatorAction("ack-backup", plan.drill_id, options)).result,
    "BACKUP_ACK_RECORDED",
  );
  await runOperatorAction("resolve", plan.drill_id, options);
  assert.equal(
    (await runOperatorAction("finalize", plan.drill_id, options)).result,
    "PASSED",
  );
  assert.equal(sends, 3);
});
