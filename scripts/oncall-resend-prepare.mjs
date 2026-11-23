import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { RunStore } from "./oncall-run-store.mjs";
import { OnCallDrill } from "./oncall-drill.mjs";
import { createResendEmailProvider } from "./oncall-resend-provider.mjs";
import { resendBinding } from "./oncall-resend-config.mjs";
import {
  RESEND_PREPARATION_APPROVAL as plan,
  RESEND_PREPARED_DRILL as approvedPlan,
} from "./oncall-resend-prepared-drill.mjs";
import { appendAudit } from "./wal-watchdog.mjs";

// No credentials, no send capability, no approval or window synthesis.
export function prepareResendRun({
  root = resolve(".local/oncall-drill"),
  env = process.env,
} = {}) {
  if (env.ONCALL_EMAIL_SEND !== "false")
    throw new Error("PREPARATION_REQUIRES_SEND_FALSE");
  const store = new RunStore(root, plan.drill_id, { create: true });
  try {
    new OnCallDrill(
      {
        drillId: plan.drill_id,
        correlationKey: plan.correlation_key,
        mode: "LIVE_DRILL",
        environment: "drill",
        ackDeadlineMs: plan.ack_deadline_ms,
        liveApproval: {
          send_approved: false,
          reference: plan.approval_reference,
          provider_confirmed: true,
          provider_binding: resendBinding(plan),
          from: plan.from,
          primary: plan.primary,
          backup: plan.backup,
          window_confirmed: false,
          window_start: null,
          window_end: null,
        },
      },
      {
        provider: createResendEmailProvider({
          store,
          env: { ONCALL_EMAIL_SEND: "false" },
          request: () => {
            throw new Error("PREPARATION_CANNOT_SEND");
          },
        }),
        persistence: store,
        auditPath: store.auditPath,
      },
    );
    return store.load().state;
  } finally {
    store.close();
  }
}

export function bindApprovedWindow({
  root = resolve(".local/oncall-drill"),
  env = process.env,
  now = () => new Date().toISOString(),
} = {}) {
  if (env.ONCALL_EMAIL_SEND !== "false")
    throw new Error("PREPARATION_REQUIRES_SEND_FALSE");
  const approved = approvedPlan;
  const store = new RunStore(root, approved.drill_id);
  try {
    const current = store.load().state;
    const p = current.live_approval;
    if (
      current.run_id !== approved.drill_id ||
      current.drill_id !== approved.drill_id ||
      current.correlation_key !== approved.correlation_key ||
      current.provider !== approved.provider ||
      current.current_phase !== "PRECHECK" ||
      current.phase_status !== "IDLE" ||
      current.terminal_status !== "ACTIVE" ||
      current.evidence_status !== "NOT_EXECUTED" ||
      p.send_approved !== false ||
      p.window_confirmed !== false ||
      p.window_start !== null ||
      p.window_end !== null ||
      p.reference !== plan.approval_reference ||
      p.from !== approved.from ||
      p.primary !== approved.primary ||
      p.backup !== approved.backup ||
      current.settings.ack_deadline_ms !== approved.ack_deadline_ms ||
      current.evidence.humanEvents.length ||
      current.evidence.email.transportEvents.length
    )
      throw new Error("PREPARED_RUN_BINDING_REJECTED");
    const at = now();
    if (!Number.isFinite(Date.parse(at)) || new Date(at).toISOString() !== at)
      throw new Error("INVALID_CLOCK");
    const approval = {
      ...p,
      send_approved: true,
      reference: approved.approval_reference,
      window_confirmed: true,
      window_start: approved.window_start,
      window_end: approved.window_end,
    };
    appendAudit(store.auditPath, {
      runId: approved.drill_id,
      correlationId: approved.correlation_key,
      type: "DRILL_WINDOW_APPROVED",
      approvalReference: approved.approval_reference,
      windowStartUtc: approved.window_start,
      windowEndUtc: approved.window_end,
      approvedAtUtc: at,
    });
    store.save({ ...current, live_approval: approval });
    return store.load().state;
  } finally {
    store.close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    if (process.argv.includes("--bind-approved-window")) {
      const state = bindApprovedWindow();
      console.log(
        JSON.stringify(
          {
            run_id: state.run_id,
            correlation_id: state.correlation_key,
            phase: state.current_phase,
            phase_status: state.phase_status,
            terminal_status: state.terminal_status,
            final_result: state.evidence_status,
            window_start_utc: state.live_approval.window_start,
            window_end_utc: state.live_approval.window_end,
            send_approved: state.live_approval.send_approved,
          },
          null,
          2,
        ),
      );
      console.log("NO EXTERNAL REQUEST\nNO EMAIL SENT");
    } else {
      const state = prepareResendRun();
      console.log(
        JSON.stringify(
          {
            run_id: state.run_id,
            drill_id: state.drill_id,
            correlation_id: state.correlation_key,
            status: "PREPARED",
            final_result: state.evidence_status,
            window_confirmed: false,
            send_approved: false,
          },
          null,
          2,
        ),
      );
      console.log("NO EXTERNAL REQUEST\nNO EMAIL SENT");
    }
  } catch {
    console.error("PREPARATION_FAILED; existing runs are never overwritten");
    process.exitCode = 1;
  }
}
