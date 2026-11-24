import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { RunStore } from "./oncall-run-store.mjs";
import { OnCallDrill } from "./oncall-drill.mjs";
import { createResendEmailProvider } from "./oncall-resend-provider.mjs";
import { appendAudit } from "./wal-watchdog.mjs";
import {
  resendConfiguration,
  assertResendGate,
} from "./oncall-resend-config.mjs";
import { RESEND_PLANNED_DRILL as OLD_PLAN } from "./oncall-resend-planned-drill.mjs";

import {
  RESEND_PREPARED_DRILL,
  RESEND_PREPARATION_APPROVAL,
  RESEND_PREPARED_DRILLS,
  RESEND_THIRD_DRILL,
  RESEND_THIRD_PREPARATION_APPROVAL,
  RESEND_FOURTH_DRILL,
  RESEND_FOURTH_PREPARATION_APPROVAL,
} from "./oncall-resend-prepared-drill.mjs";

const rootForRun = (runId) =>
  resolve(
    RESEND_PREPARED_DRILLS.some((plan) => plan.drill_id === runId)
      ? ".local/oncall-drill"
      : "docs/operations-acceptance/prepared-runs",
  );
const FAIL = (code) => {
  throw new Error(code);
};
const SAFE_OPERATOR_ERRORS = new Set([
  "RUN_ID_REJECTED",
  "LIVE_APPROVAL_REQUIRED",
  "RUN_BINDING_REJECTED",
  "RESEND_PROVIDER_REQUIRED",
  "RESEND_API_KEY_REQUIRED",
  "RESEND_FROM_REJECTED",
  "RESEND_PRIMARY_REJECTED",
  "RESEND_BACKUP_REJECTED",
  "EXPLICIT_SEND_SWITCH_REQUIRED",
  "OUTSIDE_DRILL_WINDOW",
  "RUN_NOT_APPROVABLE",
  "RUN_TERMINAL",
  "INVALID_TRANSITION",
  "DUPLICATE_EMAIL",
  "ACK_DEADLINE_NOT_REACHED",
  "TRIGGER_REQUIRED",
  "CORRELATION_MISMATCH",
  "HUMAN_ACK_INVALID",
  "HUMAN_ACK_LATE",
  "HUMAN_ACK_TEXT_MISMATCH",
  "HUMAN_IDENTITY_UNCONFIRMED",
  "COMMAND_UNKNOWN",
  "USAGE",
  "RESEND_OPERATOR_REVIEW_REQUIRED",
  "ESCALATION_NOT_REQUIRED",
  "EVIDENCE_INCOMPLETE",
  "STATE_INTEGRITY_FAILED",
  "STATE_SCHEMA_INVALID",
  "STATE_CHAIN_INVALID",
  "STATE_EVIDENCE_INVALID",
  "STATE_AUDIT_INVALID",
  "TIMEOUT_UNKNOWN",
  "DRILL_WINDOW_ACTIVE",
  "INCOMPLETE_CLOSE_NOT_ALLOWED",
  "OPERATOR_CONFIRMATION_REQUIRED",
]);
export function safeOperatorError(error) {
  return SAFE_OPERATOR_ERRORS.has(error?.message)
    ? error.message
    : "OPERATOR_COMMAND_FAILED";
}

function assertRunId(id) {
  if (id === OLD_PLAN.drill_id) return OLD_PLAN;
  const prepared = RESEND_PREPARED_DRILLS.find((plan) => plan.drill_id === id);
  if (prepared) return prepared;
  FAIL("RUN_ID_REJECTED");
}
function checkStateBinding(state) {
  const registered = assertRunId(state.run_id);
  const preparationPlans = new Map([
    [RESEND_PREPARED_DRILL.drill_id, RESEND_PREPARATION_APPROVAL],
    [RESEND_THIRD_DRILL.drill_id, RESEND_THIRD_PREPARATION_APPROVAL],
    [RESEND_FOURTH_DRILL.drill_id, RESEND_FOURTH_PREPARATION_APPROVAL],
  ]);
  const PLAN =
    state.live_approval?.send_approved === false
      ? (preparationPlans.get(state.run_id) ?? registered)
      : registered;
  const a = state.live_approval;
  if (
    state.run_id !== PLAN.drill_id ||
    state.drill_id !== PLAN.drill_id ||
    state.correlation_key !== PLAN.correlation_key ||
    state.provider !== "resend" ||
    state.environment !== "drill" ||
    state.mode !== "LIVE_DRILL" ||
    state.settings.ack_deadline_ms !== PLAN.ack_deadline_ms ||
    !a ||
    a.from !== PLAN.from ||
    a.primary !== PLAN.primary ||
    a.backup !== PLAN.backup ||
    a.reference !== PLAN.approval_reference ||
    a.send_approved !== (PLAN.send_approved ?? true) ||
    !a.provider_confirmed ||
    a.window_confirmed !== (PLAN.window_confirmed ?? true) ||
    a.window_start !== PLAN.window_start ||
    a.window_end !== PLAN.window_end
  )
    FAIL("RUN_BINDING_REJECTED");
  return state;
}
function bool(value) {
  return value === true ? "yes" : value === false ? "no" : "not recorded";
}
function summarizeStatus(state, env = process.env) {
  const events = state.evidence.email?.transportEvents ?? [];
  const ack = state.evidence.humanEvents?.find(
    (event) => event.event === "ACK",
  );
  const dispatch = (kind) =>
    events.find((event) => event.classification === kind);
  const trigger = dispatch("trigger"),
    escalation = dispatch("escalation"),
    resolve = dispatch("resolve");
  return {
    run_id: state.run_id,
    drill_id: state.drill_id,
    correlation_id: state.correlation_key,
    provider: state.provider,
    phase: state.current_phase,
    phase_status: state.phase_status,
    terminal_status: state.terminal_status,
    preparation_status: state.live_approval.send_approved
      ? "APPROVED"
      : "PREPARED",
    send_approved: state.live_approval.send_approved,
    window_confirmed: state.live_approval.window_confirmed,
    window_start_utc: state.live_approval.window_start,
    window_end_utc: state.live_approval.window_end,
    oncall_email_send: env.ONCALL_EMAIL_SEND ?? "unset",
    trigger_provider_accepted: bool(
      trigger?.transport_result === "RESEND_ACCEPTED",
    ),
    primary_ack: bool(ack?.actorRef === "primary-recipient"),
    escalation_provider_accepted: bool(
      escalation?.transport_result === "RESEND_ACCEPTED",
    ),
    backup_ack: bool(ack?.actorRef === "backup-recipient"),
    resolve_provider_accepted: bool(
      resolve?.transport_result === "RESEND_ACCEPTED",
    ),
    evidence_finalized: bool(
      state.terminal_status === "FINALIZED" && state.evidence_status === "PASS",
    ),
    final_result: state.evidence_status,
  };
}
export function readOperatorStatus(
  runId,
  { root = rootForRun(runId), env = process.env } = {},
) {
  assertRunId(runId);
  const store = new RunStore(root, runId, { readOnly: true });
  try {
    return summarizeStatus(checkStateBinding(store.load().state), env);
  } finally {
    store.close();
  }
}
export function validateOperatorApproval(
  runId,
  {
    root = rootForRun(runId),
    env = process.env,
    now = () => new Date().toISOString(),
  } = {},
) {
  const PLAN = assertRunId(runId);
  if (PLAN.send_approved === false) FAIL("LIVE_APPROVAL_REQUIRED");
  const store = new RunStore(root, runId, { readOnly: true });
  try {
    const state = checkStateBinding(store.load().state);
    if (!state.live_approval.send_approved) FAIL("LIVE_APPROVAL_REQUIRED");
    const config = resendConfiguration(env);
    if (env.ONCALL_EMAIL_SEND !== "true") FAIL("EXPLICIT_SEND_SWITCH_REQUIRED");
    if (
      state.terminal_status !== "ACTIVE" ||
      state.current_phase !== "PRECHECK" ||
      state.phase_status !== "IDLE"
    )
      FAIL("RUN_NOT_APPROVABLE");
    assertResendGate({ config, env, state, now: now() });
    return {
      run_id: runId,
      correlation_id: state.correlation_key,
      provider: state.provider,
      approval: "VALIDATED",
      sends: false,
    };
  } finally {
    store.close();
  }
}

async function ask(io, label) {
  return (await io.question(`${label}: `)).trim();
}
async function collectAck(io, { runId, correlationId, recipient, actor }) {
  const received = await ask(
    io,
    `Bestaetige den real empfangenen Text ACK ${runId} exakt (leer=abbruch)`,
  );
  if (received !== `ACK ${runId}`) FAIL("HUMAN_ACK_TEXT_MISMATCH");
  if (
    (
      await ask(io, `Ist die Identitaet von ${recipient} bestaetigt? (ja/nein)`)
    ).toLowerCase() !== "ja"
  )
    FAIL("HUMAN_IDENTITY_UNCONFIRMED");
  if (
    (await ask(io, `Correlation-ID bestaetigen (${correlationId})`)) !==
    correlationId
  )
    FAIL("CORRELATION_MISMATCH");
  const receiptAtUtc = await ask(
    io,
    "Tatsaechlicher Empfangszeitpunkt der Trigger-Mail UTC (ISO 8601, z. B. 2026-11-23T13:36:00.000Z)",
  );
  const acknowledgedAtUtc = await ask(
    io,
    "Tatsaechlicher Human-ACK-Zeitpunkt UTC (ISO 8601, z. B. 2026-11-23T13:43:00.000Z)",
  );
  const evidenceRef = await ask(
    io,
    "Evidence-Referenz des Human ACK (z. B. phone:mahsa:20261123T144300)",
  );
  const runConfirmation =
    actor === "backup-recipient"
      ? await ask(io, `Run-ID bestaetigen (${runId})`)
      : runId;
  if (runConfirmation !== runId) FAIL("RUN_ID_REJECTED");
  return {
    runId,
    correlationKey: correlationId,
    kind: "human_ack",
    actorRef: actor,
    recipient,
    identityConfirmed: true,
    evidenceRef,
    receiptConfirmed: true,
    receiptAtUtc,
    acknowledgedAtUtc,
  };
}
async function closeIncompleteRun({ runId, root, now, io }) {
  const store = new RunStore(root, runId);
  try {
    const state = checkStateBinding(store.load().state);
    const closedAtUtc = now();
    if (
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(closedAtUtc) ||
      !Number.isFinite(Date.parse(closedAtUtc)) ||
      new Date(closedAtUtc).toISOString() !== closedAtUtc
    )
      FAIL("INVALID_CLOCK");
    if (state.terminal_status !== "ACTIVE") FAIL("RUN_TERMINAL");
    if (Date.parse(closedAtUtc) < Date.parse(state.live_approval.window_end))
      FAIL("DRILL_WINDOW_ACTIVE");
    const evidence = state.evidence;
    const transportEvents = evidence.email?.transportEvents ?? [];
    if (
      state.current_phase !== "HUMAN_ACK" ||
      state.phase_status !== "IDLE" ||
      !state.live_approval.send_approved ||
      !state.live_approval.window_confirmed ||
      !evidence.dispatchEvents.some(
        (event) =>
          event.action === "TRIGGER" &&
          event.outcome === "ACCEPTED" &&
          event.correlationId === state.correlation_key,
      ) ||
      evidence.dispatchEvents.length !== 1 ||
      evidence.receiptEvents.filter((event) => event.action === "TRIGGER")
        .length !== 1 ||
      evidence.humanEvents.some((event) => event.event === "ACK") ||
      state.timestamps.acknowledgedAtUtc !== null ||
      transportEvents.some((event) =>
        ["escalation", "resolve"].includes(event.classification),
      ) ||
      evidence.dispatchEvents.some((event) => event.action === "RESOLVE") ||
      evidence.receiptEvents.some((event) => event.action === "RESOLVE") ||
      state.timestamps.resolveAtUtc !== null ||
      state.timestamps.resolveReceiptAtUtc !== null ||
      evidence.result !== "NOT_EXECUTED" ||
      evidence.executionStatus !== "RUNNING" ||
      evidence.errors.length !== 0
    )
      FAIL("INCOMPLETE_CLOSE_NOT_ALLOWED");
    const confirmation = await ask(
      io,
      "Primaere Trigger-Mail manuell empfangen und Fenster abgelaufen bestaetigt? (ja/nein)",
    );
    if (confirmation.toLowerCase() !== "ja")
      FAIL("OPERATOR_CONFIRMATION_REQUIRED");
    const close = {
      reason: "WINDOW_EXPIRED_NO_VALID_ACK",
      closedAtUtc,
      triggerProviderAccepted: true,
      primaryDeliveryObservedManually: true,
      validPrimaryAckPersisted: false,
      escalationPerformed: false,
      backupAckPersisted: false,
      resolvePersisted: false,
      windowExpired: true,
      noSendAfterWindowClose: true,
      drillSuccessEvidence: false,
      confirmationSource: "operator-confirmation",
    };
    appendAudit(store.auditPath, {
      type: "DRILL_INCOMPLETE_CLOSED",
      runId: state.run_id,
      correlationId: state.correlation_key,
      ...close,
    });
    const snapshot = structuredClone(state);
    snapshot.terminal_status = "ABORTED";
    snapshot.evidence_status = "FAIL";
    snapshot.failure_reason = "WINDOW_EXPIRED_INCOMPLETE";
    snapshot.evidence.result = "FAIL";
    snapshot.evidence.executionStatus = "ABORTED";
    snapshot.evidence.operatorClose = close;
    snapshot.evidence.errors.push({
      phase: "HUMAN_ACK",
      code: "WINDOW_EXPIRED_INCOMPLETE",
    });
    store.save(snapshot);
    return {
      result: "INCOMPLETE",
      terminal_status: "ABORTED",
      final_result: "FAIL",
      failure_reason: "WINDOW_EXPIRED_INCOMPLETE",
      sends: false,
    };
  } finally {
    store.close();
  }
}
async function prepareRunner(runId, { root, env, now, request, command }) {
  const PLAN = assertRunId(runId);
  const store = new RunStore(root, runId);
  try {
    const state = checkStateBinding(store.load().state);
    if (!state.live_approval.send_approved && command !== "resume")
      FAIL("LIVE_APPROVAL_REQUIRED");
    if (state.live_approval.send_approved && command !== "resume") {
      if (env.ONCALL_EMAIL_SEND !== "true")
        FAIL("EXPLICIT_SEND_SWITCH_REQUIRED");
      const config = resendConfiguration(env);
      if (
        config.from !== PLAN.from ||
        config.primary !== PLAN.primary ||
        config.backup !== PLAN.backup
      )
        FAIL("RUN_BINDING_REJECTED");
    }
    if (state.terminal_status !== "ACTIVE") FAIL("RUN_TERMINAL");
    const provider = createResendEmailProvider({ store, env, now, request });
    const runner = await OnCallDrill.resume(
      {
        drillId: runId,
        correlationKey: PLAN.correlation_key,
        mode: "LIVE_DRILL",
        environment: "drill",
      },
      { provider, persistence: store, now },
    );
    return { store, runner };
  } catch (error) {
    store.close();
    throw error;
  }
}
export async function runOperatorAction(
  command,
  runId,
  {
    root = rootForRun(runId),
    env = process.env,
    now = () => new Date().toISOString(),
    io = createInterface({ input: stdin, output: stdout }),
    request,
  } = {},
) {
  let active;
  try {
    const PLAN = assertRunId(runId);
    if (PLAN.send_approved === false && command !== "resume")
      FAIL("LIVE_APPROVAL_REQUIRED");
    if (command === "close-incomplete")
      return await closeIncompleteRun({ runId, root, now, io });
    if (env.ONCALL_EMAIL_PROVIDER !== "resend")
      FAIL("RESEND_PROVIDER_REQUIRED");
    active = await prepareRunner(runId, { root, env, now, request, command });
    const { runner } = active;
    if (command === "resume")
      return {
        result: "RESUMED",
        ...summarizeStatus(active.store.load().state, env),
      };
    if (command === "trigger") {
      const priorTrigger = runner.evidence.email?.transportEvents.find(
        (event) => event.classification === "trigger",
      );
      if (priorTrigger) {
        FAIL(
          priorTrigger.transport_result === "RESEND_ACCEPTED"
            ? "DUPLICATE_EMAIL"
            : "RESEND_OPERATOR_REVIEW_REQUIRED",
        );
      }
      if (runner.phase === "PRECHECK") await runner.precheck();
      if (runner.phase === "TRIGGER") await runner.trigger();
      if (runner.phase === "DELIVERY_RECEIPT") await runner.deliveryReceipt();
      if (runner.phase !== "HUMAN_ACK") FAIL("INVALID_TRANSITION");
      return {
        result: "TRIGGER_ACCEPTED",
        correlation_id: PLAN.correlation_key,
      };
    }
    if (command === "ack-primary" || command === "ack-backup") {
      if (runner.phase !== "HUMAN_ACK") FAIL("INVALID_TRANSITION");
      const backup = command === "ack-backup";
      const ack = await collectAck(io, {
        runId,
        correlationId: PLAN.correlation_key,
        recipient: backup ? PLAN.backup : PLAN.primary,
        actor: backup ? "backup-recipient" : "primary-recipient",
      });
      await runner.humanAck(ack);
      return {
        result: backup ? "BACKUP_ACK_RECORDED" : "PRIMARY_ACK_RECORDED",
        ack_path: runner.evidence.ack_path,
      };
    }
    if (command === "escalate") {
      if (runner.phase !== "HUMAN_ACK") FAIL("INVALID_TRANSITION");
      if (
        runner.evidence.humanEvents.some(
          (event) =>
            event.event === "ACK" && event.actorRef === "primary-recipient",
        )
      )
        FAIL("ESCALATION_NOT_REQUIRED");
      const accepted = runner.evidence.email?.transportEvents.some(
        (event) =>
          event.classification === "escalation" &&
          event.transport_result === "RESEND_ACCEPTED",
      );
      if (accepted) FAIL("DUPLICATE_EMAIL");
      const evidence = await runner.escalate();
      const sent = evidence.email?.transportEvents.some(
        (event) =>
          event.classification === "escalation" &&
          event.transport_result === "RESEND_ACCEPTED",
      );
      return {
        result: sent ? "ESCALATION_ACCEPTED" : "ESCALATION_NOT_REQUIRED",
      };
    }
    if (command === "resolve") {
      if (runner.phase !== "RESOLVE") FAIL("INVALID_TRANSITION");
      await runner.resolve(PLAN.correlation_key);
      return {
        result: "RESOLVE_ACCEPTED",
        correlation_id: PLAN.correlation_key,
      };
    }
    if (command === "finalize") {
      if (runner.phase === "RESOLVE_RECEIPT") await runner.resolveReceipt();
      if (runner.phase !== "EVIDENCE_FINALIZATION")
        return {
          result: runner.evidence.result === "FAIL" ? "FAILED" : "INCOMPLETE",
          phase: runner.phase,
        };
      await runner.finalize();
      return {
        result: runner.evidence.result === "PASS" ? "PASSED" : "FAILED",
      };
    }
    FAIL("COMMAND_UNKNOWN");
  } finally {
    active?.store.close();
    io.close();
  }
}

async function main(args) {
  args = args.filter((arg) => arg !== "--");
  const [command, runId, ...extra] = args;
  if (!command || !runId || extra.length) FAIL("USAGE");
  if (command === "status") {
    console.log(JSON.stringify(readOperatorStatus(runId), null, 2));
    return;
  }
  if (command === "approve") {
    console.log(JSON.stringify(validateOperatorApproval(runId), null, 2));
    console.log("NO SEND");
    return;
  }
  const result = await runOperatorAction(command, runId);
  console.log(JSON.stringify(result, null, 2));
}
const invoked =
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (invoked)
  main(process.argv.slice(2)).catch((error) => {
    console.error(safeOperatorError(error));
    process.exitCode = 1;
  });
