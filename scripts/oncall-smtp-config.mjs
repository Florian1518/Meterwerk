import { createHash } from "node:crypto";
import { EMAIL_PLAN } from "./oncall-email-provider.mjs";

export const smtpFail = (code) => {
  throw new Error(code);
};
export const validId = (value) =>
  typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/.test(value);
export const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function smtpConfiguration(env = process.env) {
  const authMethod = env.ONCALL_SMTP_AUTH_METHOD ?? "AUTO";
  if (!["AUTO", "LOGIN", "PLAIN", "CRAM-MD5"].includes(authMethod))
    smtpFail("SMTP_AUTH_METHOD_INVALID");
  if (env.ONCALL_EMAIL_PROVIDER !== "smtp") smtpFail("SMTP_PROVIDER_REQUIRED");
  const host = env.ONCALL_SMTP_HOST;
  if (
    typeof host !== "string" ||
    host.length > 253 ||
    !/^[a-zA-Z0-9][a-zA-Z0-9.-]*$/.test(host)
  )
    smtpFail("SMTP_HOST_REQUIRED");
  if (
    !/^\d{1,5}$/.test(env.ONCALL_SMTP_PORT ?? "") ||
    +env.ONCALL_SMTP_PORT < 1 ||
    +env.ONCALL_SMTP_PORT > 65535
  )
    smtpFail("SMTP_PORT_REQUIRED");
  if (!["true", "false"].includes(env.ONCALL_SMTP_SECURE))
    smtpFail("SMTP_TLS_CONFIGURATION_REQUIRED");
  for (const key of ["ONCALL_SMTP_USER", "ONCALL_SMTP_PASSWORD"]) {
    if (
      typeof env[key] !== "string" ||
      !env[key].trim() ||
      /[\r\n\0]/.test(env[key])
    )
      smtpFail("SMTP_CREDENTIALS_REQUIRED");
  }
  if (env.ONCALL_EMAIL_FROM !== EMAIL_PLAN.email_from)
    smtpFail("SMTP_FROM_REJECTED");
  if (env.ONCALL_EMAIL_PRIMARY !== EMAIL_PLAN.primary_recipient)
    smtpFail("SMTP_PRIMARY_REJECTED");
  if (env.ONCALL_EMAIL_BACKUP !== EMAIL_PLAN.backup_recipient)
    smtpFail("SMTP_BACKUP_REJECTED");
  if (env.ONCALL_EMAIL_CC || env.ONCALL_EMAIL_BCC)
    smtpFail("SMTP_CC_BCC_FORBIDDEN");
  return {
    host,
    authMethod,
    port: +env.ONCALL_SMTP_PORT,
    secure: env.ONCALL_SMTP_SECURE === "true",
    user: env.ONCALL_SMTP_USER,
    password: env.ONCALL_SMTP_PASSWORD,
    from: env.ONCALL_EMAIL_FROM,
    primary: env.ONCALL_EMAIL_PRIMARY,
    backup: env.ONCALL_EMAIL_BACKUP,
  };
}
export const smtpBinding = (config) =>
  digest({
    provider: "smtp",
    host: config.host,
    port: config.port,
    secure: config.secure,
    from: config.from,
    primary: config.primary,
    backup: config.backup,
  });

// Pure, injectable clock. Approval must come from the locked, validated RunStore.
export function assertSmtpGate({
  config,
  env,
  state,
  now,
  action,
  payloadHash,
}) {
  if (state?.mode !== "LIVE_DRILL") smtpFail("LIVE_DRILL_MODE_REQUIRED");
  if (env.ONCALL_EMAIL_SEND !== "true")
    smtpFail("EXPLICIT_SEND_SWITCH_REQUIRED");
  if (
    !validId(state.drill_id) ||
    state.run_id !== state.drill_id ||
    !validId(state.correlation_key)
  )
    smtpFail("INVALID_DRILL_BINDING");
  if (
    state.provider !== "smtp" ||
    state.environment !== "drill" ||
    state.terminal_status !== "ACTIVE" ||
    state.failure_reason ||
    state.evidence?.result === "FAIL"
  )
    smtpFail("RUN_NOT_SENDABLE");
  const approval = state.live_approval;
  if (
    !approval ||
    approval.send_approved !== true ||
    !validId(approval.reference) ||
    approval.provider_confirmed !== true ||
    approval.provider_binding !== smtpBinding(config)
  )
    smtpFail("LIVE_APPROVAL_REQUIRED");
  if (
    approval.from !== EMAIL_PLAN.email_from ||
    approval.primary !== EMAIL_PLAN.primary_recipient ||
    approval.backup !== EMAIL_PLAN.backup_recipient
  )
    smtpFail("APPROVED_RECIPIENT_MISMATCH");
  if (
    approval.window_confirmed !== true ||
    approval.window_start !== EMAIL_PLAN.window_start ||
    approval.window_end !== EMAIL_PLAN.window_end
  )
    smtpFail("CONFIRMED_WINDOW_REQUIRED");
  const at = Date.parse(now);
  if (
    !Number.isFinite(at) ||
    new Date(at).toISOString() !== now ||
    at < Date.parse(approval.window_start) ||
    at >= Date.parse(approval.window_end)
  )
    smtpFail("OUTSIDE_DRILL_WINDOW");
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
      smtpFail("CONTRADICTORY_RUN_PHASE");
    if (action !== "escalation") {
      const dispatch = state.evidence?.dispatchEvents?.find(
        (d) => d.action === action.toUpperCase(),
      );
      if (
        dispatch?.outcome !== "PENDING" ||
        dispatch.payloadSha256 !== payloadHash
      )
        smtpFail("DISPATCH_INTENT_REQUIRED");
    }
  }
  return true;
}
