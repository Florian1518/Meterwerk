import assert from "node:assert/strict";
import test, { before, after } from "node:test";
import { plannedFixture } from "./helpers/oncall-planned-fixture.mjs";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { RunStore } from "../scripts/oncall-run-store.mjs";
import { RESEND_PLANNED_DRILL as plan } from "../scripts/oncall-resend-planned-drill.mjs";
import { assertResendGate } from "../scripts/oncall-resend-config.mjs";

const root = resolve("docs/operations-acceptance/prepared-runs");
let syntheticRoot;
let cleanup;
before(() => {
  syntheticRoot = plannedFixture(
    {
      after: (fn) => {
        cleanup = fn;
      },
    },
    {
      ONCALL_EMAIL_PROVIDER: "resend",
      ONCALL_RESEND_API_KEY: "re_synthetic_preparation_test_key",
      ONCALL_EMAIL_FROM: plan.from,
      ONCALL_EMAIL_PRIMARY: plan.primary,
      ONCALL_EMAIL_BACKUP: plan.backup,
      ONCALL_EMAIL_SEND: "false",
    },
  );
});
after(() => cleanup?.());
const load = () => {
  const store = new RunStore(syntheticRoot, plan.drill_id, { readOnly: true });
  try {
    return store.load().state;
  } finally {
    store.close();
  }
};
const config = { from: plan.from, primary: plan.primary, backup: plan.backup };
const gate = (state, now, send = "true") =>
  assertResendGate({
    config,
    state,
    now,
    env: { ONCALL_EMAIL_SEND: send },
  });

test("one persisted preparation has no dispatch, receipt, ACK or completed phase", () => {
  const state = load();
  assert.equal(state.run_id, plan.drill_id);
  assert.equal(state.correlation_key, plan.correlation_key);
  assert.equal(state.current_phase, "PRECHECK");
  assert.equal(state.phase_status, "IDLE");
  assert.equal(state.evidence_status, "NOT_EXECUTED");
  assert.equal(state.settings.ack_deadline_ms, 300000);
  for (const key of [
    "dispatchEvents",
    "receiptEvents",
    "humanEvents",
    "phases",
  ])
    assert.deepEqual(state.evidence[key], []);
  assert.equal(state.evidence.email.backup_independent, true);
  const worksheet = JSON.parse(
    readFileSync(
      resolve(root, plan.drill_id, "evidence-worksheet.json"),
      "utf8",
    ),
  );
  assert.equal(worksheet.final_result, "NOT_EXECUTED");
  assert.equal(worksheet.escalation_required, null);
  assert.equal(worksheet.reviewer_confirmation, null);
  const preview = readFileSync(
    resolve(root, plan.drill_id, "trigger-preview.txt"),
    "utf8",
  );
  assert.ok(preview.includes("TEST / DRILL – KEINE ECHTE STÖRUNG"));
  assert.ok(preview.includes(`ACK ${plan.drill_id}`));
});

test("planned gate remains closed with send=false, including inside window", () => {
  assert.throws(
    () => gate(load(), plan.window_start, "false"),
    /EXPLICIT_SEND_SWITCH_REQUIRED/,
  );
});

test("pure gate checks exact approved UTC bounds without sending", () => {
  assert.equal(gate(load(), plan.window_start), true);
  assert.equal(gate(load(), "2026-11-23T09:29:59.999Z"), true);
  for (const at of [
    "2026-11-23T08:59:59.999Z",
    plan.window_end,
    "2026-11-24T09:00:00.000Z",
  ])
    assert.throws(() => gate(load(), at), /OUTSIDE_DRILL_WINDOW/);
});

test("future window cannot be reused for other runs or correlations", () => {
  for (const patch of [
    { run_id: "another-run", drill_id: "another-run" },
    { correlation_key: "drill:another-correlation" },
    {
      live_approval: { ...load().live_approval, reference: "another-approval" },
    },
    {
      live_approval: {
        ...load().live_approval,
        window_end: "2026-11-23T10:30:00.000Z",
      },
    },
  ])
    assert.throws(() => gate({ ...load(), ...patch }, plan.window_start));
});
