import { createHash } from "node:crypto";
import { EMAIL_PLAN } from "./oncall-email-provider.mjs";
import { RESEND_PLANNED_DRILL } from "./oncall-resend-planned-drill.mjs";

import { RESEND_PREPARED_DRILLS } from "./oncall-resend-prepared-drill.mjs";

export const RESEND_ENDPOINT = "https://api.resend.com/emails";
export const resendFail = (code) => {
  throw new Error(code);
};
export const validId = (value) =>
  typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/.test(value);
export const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function resendConfiguration(env = process.env) {
  if (env.ONCALL_EMAIL_PROVIDER !== "resend")
    resendFail("RESEND_PROVIDER_REQUIRED");
  // Syntax only. Validity/permissions/domain verification cannot be established offline.
  if (
    typeof env.ONCALL_RESEND_API_KEY !== "string" ||
    !/^re_[A-Za-z0-9_-]{10,200}$/.test(env.ONCALL_RESEND_API_KEY)
  )
    resendFail("RESEND_API_KEY_REQUIRED");
  if (env.ONCALL_EMAIL_FROM !== EMAIL_PLAN.email_from)
    resendFail("RESEND_FROM_REJECTED");
  if (env.ONCALL_EMAIL_PRIMARY !== EMAIL_PLAN.primary_recipient)
    resendFail("RESEND_PRIMARY_REJECTED");
  if (env.ONCALL_EMAIL_BACKUP !== EMAIL_PLAN.backup_recipient)
    resendFail("RESEND_BACKUP_REJECTED");
  if (env.ONCALL_EMAIL_CC || env.ONCALL_EMAIL_BCC)
    resendFail("RESEND_CC_BCC_FORBIDDEN");
  if (env.ONCALL_EMAIL_ENDPOINT || env.ONCALL_RESEND_ENDPOINT)
    resendFail("RESEND_ENDPOINT_OVERRIDE_FORBIDDEN");
  if (!["false", "true"].includes(env.ONCALL_EMAIL_SEND))
    resendFail("RESEND_SEND_SWITCH_REQUIRED");
  return {
    apiKey: env.ONCALL_RESEND_API_KEY,
    from: env.ONCALL_EMAIL_FROM,
    primary: env.ONCALL_EMAIL_PRIMARY,
    backup: env.ONCALL_EMAIL_BACKUP,
  };
}
export const resendBinding = (config) =>
  digest({
    provider: "resend",
    endpoint: RESEND_ENDPOINT,
    from: config.from,
    primary: config.primary,
    backup: config.backup,
  });

// Pure, injectable clock. Approval must come from the locked, validated RunStore.
export function assertResendGate({
  config,
  env,
  state,
  now,
  action,
  payloadHash,
}) {
  if (state?.mode !== "LIVE_DRILL") resendFail("LIVE_DRILL_MODE_REQUIRED");
  if (env.ONCALL_EMAIL_SEND !== "true")
    resendFail("EXPLICIT_SEND_SWITCH_REQUIRED");
  if (
    !validId(state.drill_id) ||
    state.run_id !== state.drill_id ||
    !validId(state.correlation_key)
  )
    resendFail("INVALID_DRILL_BINDING");
  if (
    state.provider !== "resend" ||
    state.environment !== "drill" ||
    state.terminal_status !== "ACTIVE" ||
    state.failure_reason ||
    state.evidence?.result === "FAIL"
  )
    resendFail("RUN_NOT_SENDABLE");
  const preparedPlan = RESEND_PREPARED_DRILLS.find(
    (plan) => plan.drill_id === state.run_id,
  );
  const approval = state.live_approval;
  if (
    !approval ||
    approval.send_approved !== true ||
    !validId(approval.reference) ||
    approval.provider_confirmed !== true ||
    approval.provider_binding !== resendBinding(config)
  )
    resendFail("LIVE_APPROVAL_REQUIRED");
  if (
    approval.from !== EMAIL_PLAN.email_from ||
    approval.primary !== EMAIL_PLAN.primary_recipient ||
    approval.backup !== EMAIL_PLAN.backup_recipient
  )
    resendFail("APPROVED_RECIPIENT_MISMATCH");
  const planned = state.run_id === RESEND_PLANNED_DRILL.drill_id;
  if (
    preparedPlan &&
    (state.correlation_key !== preparedPlan.correlation_key ||
      approval.reference !== preparedPlan.approval_reference)
  )
    resendFail("PLANNED_DRILL_BINDING_MISMATCH");
  if (
    planned &&
    (state.correlation_key !== RESEND_PLANNED_DRILL.correlation_key ||
      approval.reference !== RESEND_PLANNED_DRILL.approval_reference)
  )
    resendFail("PLANNED_DRILL_BINDING_MISMATCH");
  const window = preparedPlan
    ? preparedPlan
    : planned
      ? RESEND_PLANNED_DRILL
      : EMAIL_PLAN;
  if (
    approval.window_confirmed !== true ||
    approval.window_start !== window.window_start ||
    approval.window_end !== window.window_end
  )
    resendFail("CONFIRMED_WINDOW_REQUIRED");
  const at = Date.parse(now);
  if (
    !Number.isFinite(at) ||
    new Date(at).toISOString() !== now ||
    at < Date.parse(approval.window_start) ||
    at >= Date.parse(approval.window_end)
  )
    resendFail("OUTSIDE_DRILL_WINDOW");
  if (action) {
    const phase = {
      trigger: "TRIGGER",
      escalation: "HUMAN_ACK",
      resolve: "RESOLVE",
    }[action];
    if (
      !phase ||
      state.current_phase !== phase ||
      (action !== "escalation" && state.phase_status !== "STARTED")
    )
      resendFail("CONTRADICTORY_RUN_PHASE");
    if (action !== "escalation") {
      const dispatch = state.evidence?.dispatchEvents?.find(
        (d) => d.action === action.toUpperCase(),
      );
      if (
        dispatch?.outcome !== "PENDING" ||
        dispatch.payloadSha256 !== payloadHash
      )
        resendFail("DISPATCH_INTENT_REQUIRED");
    }
  }
  return true;
}
