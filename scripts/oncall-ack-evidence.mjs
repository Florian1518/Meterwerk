// Pure validation shared by the runner, persisted checkpoints and final evidence.
const fail = () => {
  throw new Error("HUMAN_ACK_INVALID");
};
const utc = (v) =>
  typeof v === "string" &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString() === v;
const identifier = (v) =>
  typeof v === "string" && /^[A-Za-z0-9._:-]{1,120}$/.test(v);
export function liveAckFields(e, addresses) {
  const events = e.email?.transportEvents;
  const acks = e.humanEvents?.filter((h) => h.event === "ACK");
  const seen = e.humanEvents?.filter((h) => h.event === "SEEN");
  if (
    e.mode !== "LIVE_DRILL" ||
    !["resend", "smtp"].includes(e.provider) ||
    !Array.isArray(events) ||
    acks?.length !== 1 ||
    seen?.length !== 1
  )
    fail();
  const ack = acks[0],
    receipt = seen[0];
  const backup = ack.actorRef === "backup-recipient";
  const path = backup ? "backup_ack_after_escalation" : "primary_ack";
  const recipient = backup ? addresses?.backup : addresses?.primary;
  if (!recipient || (!backup && ack.actorRef !== "primary-recipient")) fail();
  const accepted =
    e.provider === "resend" ? "RESEND_ACCEPTED" : "SMTP_ACCEPTED";
  const triggers = events.filter((t) => t.classification === "trigger");
  const escalations = events.filter((t) => t.classification === "escalation");
  if (
    triggers.length !== 1 ||
    escalations.length > 1 ||
    events.filter((t) => t.classification === "resolve").length > 1 ||
    events.some(
      (t) => !["trigger", "escalation", "resolve"].includes(t.classification),
    )
  )
    fail();
  const validTransport = (t) =>
    t &&
    t.provider === e.provider &&
    t.drill_id === e.runId &&
    t.correlation_key === e.correlationId &&
    t.transport_result === accepted &&
    t.ambiguity_state === "NONE" &&
    (e.provider === "resend"
      ? typeof t.provider_message_id === "string" &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
          t.provider_message_id,
        ) &&
        t.api_result === "RESEND_ACCEPTED" &&
        [200, 201].includes(t.http_status)
      : typeof t.provider_message_id === "string" &&
        /^<[a-f0-9]{64}@meterwerk-drill\.invalid>$/.test(
          t.provider_message_id,
        )) &&
    utc(t.send_attempt_timestamp) &&
    utc(t.server_accept_timestamp) &&
    Date.parse(t.send_attempt_timestamp) <=
      Date.parse(t.server_accept_timestamp);
  const trigger = triggers[0],
    escalation = escalations[0];
  if (
    !validTransport(trigger) ||
    trigger.server_accept_timestamp !== e.timestamps.deliveryAtUtc ||
    trigger.recipient !== addresses?.primary ||
    (escalation && !validTransport(escalation))
  )
    fail();
  const deadline =
    Date.parse(trigger.server_accept_timestamp) +
    e.localTargetsMs?.receiptToAcknowledgement;
  if (
    !Number.isFinite(deadline) ||
    e.localTargetsMs?.receiptToAcknowledgement !== 300000
  )
    fail();
  for (const h of e.humanEvents) {
    if (
      h.ackKind !== "human_ack" ||
      h.actorRef !== ack.actorRef ||
      h.recipient !== recipient ||
      h.identityConfirmed !== true ||
      h.runId !== e.runId ||
      h.correlationId !== e.correlationId ||
      h.ackPath !== path ||
      !identifier(h.identityEvidenceRef) ||
      h.identityEvidenceRef !== h.evidenceRef ||
      !utc(h.occurredAtUtc) ||
      !utc(h.capturedAtUtc) ||
      Date.parse(h.occurredAtUtc) > Date.parse(h.capturedAtUtc)
    )
      fail();
  }
  if (
    ack.occurredAtUtc !== e.timestamps.acknowledgedAtUtc ||
    receipt.occurredAtUtc !== e.timestamps.humanReceiptAtUtc ||
    Date.parse(ack.occurredAtUtc) < Date.parse(receipt.occurredAtUtc) ||
    Date.parse(receipt.occurredAtUtc) <
      Date.parse(trigger.server_accept_timestamp)
  )
    fail();
  if (backup) {
    if (
      !validTransport(escalation) ||
      escalation.recipient !== recipient ||
      Date.parse(escalation.send_attempt_timestamp) < deadline ||
      Date.parse(escalation.server_accept_timestamp) < deadline ||
      Date.parse(receipt.occurredAtUtc) <
        Date.parse(escalation.server_accept_timestamp) ||
      Date.parse(ack.occurredAtUtc) < deadline
    )
      fail();
  } else if (Date.parse(ack.occurredAtUtc) > deadline || escalation) fail();
  return {
    ack_actor: ack.actorRef,
    ack_recipient: recipient,
    ack_path: path,
    primary_ack_missing: backup,
    backup_escalation_sent: !!escalation,
    backup_ack_timestamp: backup ? ack.occurredAtUtc : null,
    resolve_authorized_by_ack_path: path,
  };
}
export function validateLiveAckEvidence(e, addresses) {
  const fields = liveAckFields(e, addresses);
  for (const [key, value] of Object.entries(fields))
    if (e[key] !== value) fail();
  const escalation = e.email.transportEvents.find(
    (t) => t.classification === "escalation",
  );
  if (
    e.email.primary_recipient !== addresses?.primary ||
    e.email.backup_recipient !== addresses?.backup ||
    e.email.escalation_timestamp !==
      (escalation?.server_accept_timestamp ?? null) ||
    e.email.escalation_required !== fields.backup_escalation_sent ||
    e.email.primary_ack_timestamp !==
      (fields.primary_ack_missing ? null : e.timestamps.acknowledgedAtUtc) ||
    e.email.escalation_message_id !==
      (fields.backup_escalation_sent
        ? e.email.transportEvents.find((t) => t.classification === "escalation")
            .provider_message_id
        : null)
  )
    fail();
  return true;
}
