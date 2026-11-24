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
  preparation_reference: "preparation-only-after-61e0bb2",
  send_approved: true,
  window_confirmed: true,
});
export const RESEND_PREPARATION_APPROVAL = Object.freeze({
  ...RESEND_PREPARED_DRILL,
  window_start: null,
  window_end: null,
  approval_reference: RESEND_PREPARED_DRILL.preparation_reference,
  send_approved: false,
  window_confirmed: false,
});

// Third run: a fresh run/correlation pair and the newly approved window.
export const RESEND_THIRD_DRILL = Object.freeze({
  drill_id: "resend-20261123-bfc8412a-73a2-4447-bd8d-f0a06efb1f7c",
  correlation_key: "drill:6adc15db-3b43-4c0e-a755-d97e92476216",
  provider: "resend",
  from: "alerts@alerts.meterwerk.store",
  primary: "mahsa.serajian02@gmail.com",
  backup: "mahsa.serajian@fesch-elektrotechnik.de",
  window_start: "2026-11-23T13:15:00.000Z",
  window_end: "2026-11-23T13:45:00.000Z",
  timezone: "Europe/Berlin",
  ack_deadline_ms: 300000,
  approval_reference: "user-approved-window-20261123-1415-1445",
  preparation_reference: "preparation-only-third-run-20261123-1415",
  send_approved: true,
  window_confirmed: true,
});

export const RESEND_THIRD_PREPARATION_APPROVAL = Object.freeze({
  ...RESEND_THIRD_DRILL,
  window_start: null,
  window_end: null,
  approval_reference: RESEND_THIRD_DRILL.preparation_reference,
  send_approved: false,
  window_confirmed: false,
});

// Fourth run: a fresh run/correlation pair and the newly approved window.
export const RESEND_FOURTH_DRILL = Object.freeze({
  drill_id: "resend-20261124-ca1c9e93-ca20-471b-ab15-8712be6560d0",
  correlation_key: "drill:debfd782-8fc7-4777-8ecf-d043c79e11b1",
  provider: "resend",
  from: "alerts@alerts.meterwerk.store",
  primary: "mahsa.serajian02@gmail.com",
  backup: "mahsa.serajian@fesch-elektrotechnik.de",
  window_start: "2026-11-24T08:30:00.000Z",
  window_end: "2026-11-24T09:30:00.000Z",
  timezone: "Europe/Berlin",
  ack_deadline_ms: 300000,
  approval_reference: "user-approved-window-20261124-0930-1030",
  preparation_reference: "preparation-only-fourth-run-20261124-0930",
  send_approved: true,
  window_confirmed: true,
});

export const RESEND_FOURTH_PREPARATION_APPROVAL = Object.freeze({
  ...RESEND_FOURTH_DRILL,
  window_start: null,
  window_end: null,
  approval_reference: RESEND_FOURTH_DRILL.preparation_reference,
  send_approved: false,
  window_confirmed: false,
});

export const RESEND_PREPARED_DRILLS = Object.freeze([
  RESEND_PREPARED_DRILL,
  RESEND_THIRD_DRILL,
  RESEND_FOURTH_DRILL,
]);
