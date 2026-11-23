// One user-approved window for the existing prepared run only.
export const RESEND_PREPARED_DRILL = Object.freeze({
  drill_id: "resend-20261123-6e190777-0b5b-4a2e-8d8e-d17d8de83fb6",
  correlation_key: "drill:32903383-25b7-4d57-be8c-0cc22d515d5a",
  provider: "resend",
  from: "alerts@alerts.meterwerk.store",
  primary: "mahsa.serajian02@gmail.com",
  backup: "mahsa.serajian@fesch-elektrotechnik.de",
  window_start: "2026-11-23T12:00:00.000Z",
  window_end: "2026-11-23T12:30:00.000Z",
  timezone: "Europe/Berlin",
  ack_deadline_ms: 300000,
  approval_reference: "user-approved-window-20261123-1300-1330",
  send_approved: true,
  window_confirmed: true,
});
export const RESEND_PREPARATION_APPROVAL = Object.freeze({
  ...RESEND_PREPARED_DRILL,
  window_start: null,
  window_end: null,
  approval_reference: "preparation-only-after-61e0bb2",
  send_approved: false,
  window_confirmed: false,
});
