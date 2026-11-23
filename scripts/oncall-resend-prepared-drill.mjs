import { EMAIL_PLAN } from "./oncall-email-provider.mjs";

// Preparation only: no send approval and no live window. Old plan stays immutable.
export const RESEND_PREPARED_DRILL = Object.freeze({
  drill_id: "resend-20261123-6e190777-0b5b-4a2e-8d8e-d17d8de83fb6",
  correlation_key: "drill:32903383-25b7-4d57-be8c-0cc22d515d5a",
  provider: "resend",
  from: EMAIL_PLAN.email_from,
  primary: EMAIL_PLAN.primary_recipient,
  backup: EMAIL_PLAN.backup_recipient,
  window_start: null,
  window_end: null,
  timezone: "Europe/Berlin",
  ack_deadline_ms: 300000,
  approval_reference: "preparation-only-after-61e0bb2",
  send_approved: false,
  window_confirmed: false,
});
