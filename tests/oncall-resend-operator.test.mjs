import assert from "node:assert/strict";
import test from "node:test";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  readOperatorStatus,
  runOperatorAction,
  validateOperatorApproval,
} from "../scripts/oncall-resend-operator-cli.mjs";
import { RESEND_PLANNED_DRILL as PLAN } from "../scripts/oncall-resend-planned-drill.mjs";
import { EMAIL_PLAN } from "../scripts/oncall-email-provider.mjs";

const prepared = join(
  process.cwd(),
  "docs/operations-acceptance/prepared-runs",
);
const envFor = (send = "true") => ({
  ONCALL_EMAIL_PROVIDER: "resend",
  ONCALL_RESEND_API_KEY: "re_synthetic_operator_test_key",
  ONCALL_EMAIL_FROM: EMAIL_PLAN.email_from,
  ONCALL_EMAIL_PRIMARY: EMAIL_PLAN.primary_recipient,
  ONCALL_EMAIL_BACKUP: EMAIL_PLAN.backup_recipient,
  ONCALL_EMAIL_SEND: send,
});
function fixture(t, send = "true") {
  const root = mkdtempSync(join(tmpdir(), "operator-cli-synthetic-"));
  cpSync(join(prepared, PLAN.drill_id), join(root, PLAN.drill_id), {
    recursive: true,
  });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  let at = PLAN.window_start;
  const requests = [];
  const answers = [];
  const io = {
    question: async () => answers.shift() ?? "",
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

test("operator status reads the prepared run without changing its state", () => {
  const secret = "re_synthetic_operator_never_print_this";
  const status = readOperatorStatus(PLAN.drill_id, {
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
        now: () => "2026-11-23T08:59:59.999Z",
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
});

test("operator escalation then backup ACK resolves and finalizes the same run", async (t) => {
  const f = fixture(t);
  await runOperatorAction("trigger", PLAN.drill_id, f.options);
  f.set(299_999);
  await assert.rejects(
    runOperatorAction("escalate", PLAN.drill_id, f.options),
    /ACK_DEADLINE_NOT_REACHED/,
  );
  f.set(300_000);
  assert.equal(
    (await runOperatorAction("escalate", PLAN.drill_id, f.options)).result,
    "ESCALATION_ACCEPTED",
  );
  f.set(360_000);
  f.ack("backup-recipient");
  assert.equal(
    (await runOperatorAction("ack-backup", PLAN.drill_id, f.options)).result,
    "BACKUP_ACK_RECORDED",
  );
  await runOperatorAction("resolve", PLAN.drill_id, f.options);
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
