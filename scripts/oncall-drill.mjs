import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createHash } from "node:crypto";
import { appendAudit, createNotification } from "./wal-watchdog.mjs";
import { ONCALL_PHASE_TIMEOUT_MS } from "./oncall-timeouts.mjs";

import {
  liveAckFields,
  validateLiveAckEvidence,
} from "./oncall-ack-evidence.mjs";

export const PHASES = Object.freeze([
  "PRECHECK",
  "TRIGGER",
  "DELIVERY_RECEIPT",
  "HUMAN_ACK",
  "RESOLVE",
  "RESOLVE_RECEIPT",
  "EVIDENCE_FINALIZATION",
]);
export const STATUS = Object.freeze({
  human: "HUMAN EXTERNAL NOTIFICATION / ON-CALL: PENDING REAL HUMAN DRILL",
  operational: "PHASE 3 OPERATIONAL ACCEPTANCE: PENDING EXTERNAL VALIDATION",
});
const id = (value) =>
  typeof value === "string" && /^[A-Za-z0-9._:-]{1,120}$/.test(value);
const utc = (value) =>
  typeof value === "string" &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value;
const fail = (code) => {
  throw new Error(code);
};
const RESTORE_TOKEN = Symbol("validated-run-store-restore");
export const emailAcceptance = (provider) =>
  provider === "resend" ? "resend_api_acceptance" : "smtp_server_acceptance";
const codes = new Set([
  "EXPLICIT_SEND_SWITCH_REQUIRED",
  "RESEND_API_KEY_REQUIRED",
  "RESEND_FROM_REJECTED",
  "RESEND_PRIMARY_REJECTED",
  "RESEND_BACKUP_REJECTED",
  "OUTSIDE_DRILL_WINDOW",
  "ACK_DEADLINE_NOT_REACHED",
  "DUPLICATE_EMAIL",
  "TRIGGER_REQUIRED",
  "RECIPIENT_REJECTED",
  "APPROVED_RECIPIENT_MISMATCH",
  "PLANNED_DRILL_BINDING_MISMATCH",
  "LIVE_APPROVAL_REQUIRED",
  "HUMAN_ACK_INVALID",
  "RESEND_OPERATOR_REVIEW_REQUIRED",
  "RESEND_TRANSPORT_FAILED",
  "SMTP_OPERATOR_REVIEW_REQUIRED",
  "SMTP_TRANSPORT_FAILED",
  "PROVIDER_UNCONFIGURED",
  "LIVE_APPROVAL_REQUIRED",
  "LIVE_PROVIDER_NOT_IMPLEMENTED",
  "INVALID_MODE",
  "INVALID_CONFIGURATION",
  "INVALID_CORRELATION_KEY",
  "INVALID_SEVERITY",
  "INVALID_TRANSITION",
  "LOCAL_PROVIDER_REQUIRED",
  "PROVIDER_CAPABILITY_MISSING",
  "TRIGGER_FAILED",
  "RESOLVE_FAILED",
  "TIMEOUT_UNKNOWN",
  "RECEIPT_MISSING",
  "RECEIPT_INVALID",
  "CORRELATION_MISMATCH",
  "HUMAN_ACK_MISSING",
  "HUMAN_ACK_INVALID",
  "HUMAN_ACK_LATE",
  "EVIDENCE_INCOMPLETE",
  "INVALID_CLOCK",
  "AUDIT_UNAVAILABLE",
  "STATE_MISSING",
  "STATE_SCHEMA_INVALID",
  "STATE_INTEGRITY_FAILED",
  "STATE_PATH_INVALID",
  "STATE_IMMUTABLE",
  "STATE_CHAIN_INVALID",
  "STATE_BINDING_CHANGED",
  "STATE_EVIDENCE_INVALID",
  "STATE_PHASES_INVALID",
  "STATE_EVIDENCE_MISSING",
  "STATE_CORRELATION_INVALID",
  "STATE_RESUME_INVALID",
  "STATE_AUDIT_MISSING",
  "STATE_AUDIT_INVALID",
  "RESUME_BINDING_MISMATCH",
  "RUN_TERMINAL",
  "RUN_UNKNOWN",
  "RUN_ID_INVALID",
  "RUN_LOCKED",
  "RUN_LOCK_INVALID",
  "RUN_LOCK_REQUIRED",
  "RUN_ALREADY_EXISTS",
  "EVIDENCE_RETENTION_REQUIRED",
  "RECOVERY_UNCERTAIN_INTENT",
  "RECOVERY_DELIVERY_UNKNOWN",
  "RECOVERY_REQUIRES_REVIEW",
  "STATE_MISMATCH",
]);
const safeCode = (error) =>
  codes.has(error?.message) ? error.message : "PROVIDER_OPERATION_FAILED";

export function checkPreconditions(config, provider) {
  const mode = config.mode ?? "DRY_RUN";
  if (!["DRY_RUN", "LIVE", "LIVE_DRILL"].includes(mode)) fail("INVALID_MODE");
  if (mode === "LIVE_DRILL") {
    if (
      !["smtp", "resend"].includes(provider?.id) ||
      provider.scope !== "external" ||
      config.environment !== "drill" ||
      config.ackDeadlineMs !== 300000 ||
      !id(config.drillId) ||
      !id(config.correlationKey)
    )
      fail("INVALID_CONFIGURATION");
    provider.precheck();
    return;
  }
  if (mode === "LIVE") {
    const a = config.approval;
    if (
      config.liveDrill !== true ||
      !a ||
      a.provider !== provider?.id ||
      !id(a.channelRef) ||
      !id(a.recipientRef) ||
      !id(a.sendApprovalRef)
    )
      fail("LIVE_APPROVAL_REQUIRED");
    // Necessary approvals are not sufficient: no reviewed external binding yet.
    fail("LIVE_PROVIDER_NOT_IMPLEMENTED");
  }
  if (
    !id(config.drillId) ||
    config.environment !== "synthetic" ||
    !Number.isSafeInteger(config.timeoutMs) ||
    config.timeoutMs < 1 ||
    config.timeoutMs > 30000 ||
    !Number.isSafeInteger(config.ackDeadlineMs) ||
    config.ackDeadlineMs < 1
  )
    fail("INVALID_CONFIGURATION");
  if (!id(config.correlationKey)) fail("INVALID_CORRELATION_KEY");
  if (config.severity !== "critical" || config.priority !== "high")
    fail("INVALID_SEVERITY");
  if (!provider) fail("PROVIDER_UNCONFIGURED");
  if (provider.scope !== "loopback" || !id(provider.id))
    fail("LOCAL_PROVIDER_REQUIRED");
  for (const [capability, method] of [
    ["trigger", "trigger"],
    ["receipt", "getReceipt"],
    ["resolve", "resolve"],
    ["resolveReceipt", "getResolveReceipt"],
  ]) {
    if (
      provider.capabilities?.[capability] !== true ||
      typeof provider[method] !== "function"
    )
      fail("PROVIDER_CAPABILITY_MISSING");
  }
}

// Local validation schema v2: preserves the blank v1 supplement fields while
// adding explicit synthetic scope. It cannot validate a real human drill.
export function validateLocalEvidence(e) {
  if (e?.mode !== "DRY_RUN") fail("EVIDENCE_INCOMPLETE");
  return validateDrillEvidence(e);
}

export function validateDrillEvidence(e) {
  const live = e?.mode === "LIVE_DRILL";
  if (
    !e ||
    !e.timestamps ||
    !e.resolve ||
    !e.operationalStatuses ||
    ![
      e.phases,
      e.dispatchEvents,
      e.receiptEvents,
      e.humanEvents,
      e.errors,
    ].every(Array.isArray)
  )
    fail("EVIDENCE_INCOMPLETE");
  if (
    e.schemaVersion !== 2 ||
    e.recordKind !==
      (live ? "HUMAN_ON_CALL_LIVE_DRILL" : "HUMAN_ON_CALL_LOCAL_VALIDATION") ||
    e.mode !== (live ? "LIVE_DRILL" : "DRY_RUN") ||
    e.synthetic !== !live ||
    e.real !== live ||
    e.evidenceType !== (live ? "human drill" : "synthetic test") ||
    e.environment !== (live ? "drill" : "synthetic") ||
    !id(e.provider) ||
    e.providerScope !== (live ? "external" : "loopback") ||
    !id(e.runId) ||
    e.incidentKey !== e.correlationId ||
    !id(e.incidentKey) ||
    e.operationalStatuses?.human !== STATUS.human ||
    e.operationalStatuses?.operational !== STATUS.operational
  )
    fail("EVIDENCE_INCOMPLETE");
  if (e.result !== "PASS" || e.executionStatus !== "COMPLETED")
    fail("EVIDENCE_INCOMPLETE");
  const times = [
    "triggerAtUtc",
    "deliveryAtUtc",
    "humanReceiptAtUtc",
    "acknowledgedAtUtc",
    "resolveAtUtc",
    "resolveReceiptAtUtc",
  ].map((key) => e.timestamps[key]);
  if (
    !e.resume ||
    typeof e.resume.resumed !== "boolean" ||
    !Number.isSafeInteger(e.resume.resume_count) ||
    e.resume.resume_count < 0 ||
    e.resume.resumed !== e.resume.resume_count > 0 ||
    !Array.isArray(e.resume.events) ||
    e.resume.events.length !== e.resume.resume_count ||
    e.resume.events.some(
      (r) =>
        !PHASES.includes(r.previous_phase) ||
        !utc(r.resumed_at) ||
        !Number.isSafeInteger(r.state_version) ||
        r.recovery_reason !== "PROCESS_INTERRUPTED",
    ) ||
    times.some((t) => !utc(t)) ||
    times.some((t, i) => i > 0 && Date.parse(t) < Date.parse(times[i - 1]))
  )
    fail("EVIDENCE_INCOMPLETE");
  if (
    e.phases.length !== PHASES.length ||
    e.phases.some((p, i) => p.phase !== PHASES[i] || p.result !== "PASS") ||
    e.dispatchEvents.length !== 2 ||
    e.receiptEvents.length !== 2 ||
    e.humanEvents.filter((h) => h.event === "ACK").length !== 1 ||
    !e.humanEvents.some((h) => h.event === "SEEN") ||
    e.humanEvents.some(
      (h) =>
        h.ackKind !== (live ? "human_ack" : "synthetic_human_ack") ||
        !id(h.actorRef) ||
        !id(h.evidenceRef),
    ) ||
    [...e.dispatchEvents, ...e.receiptEvents, ...e.humanEvents].some(
      (v) => v.correlationId !== e.correlationId,
    ) ||
    e.resolve.sameIncidentVerified !== true ||
    e.resolve.additionalIncidentCount !== 0 ||
    e.resolve.triggerProviderIncidentRef !==
      e.resolve.resolveProviderIncidentRef ||
    !id(e.resolve.triggerProviderIncidentRef) ||
    e.errors.length !== 0
  )
    fail("EVIDENCE_INCOMPLETE");
  for (const [index, action, severity, priority, sentField, receiptField] of [
    [0, "TRIGGER", "critical", "high", "triggerAtUtc", "deliveryAtUtc"],
    [1, "RESOLVE", "info", "normal", "resolveAtUtc", "resolveReceiptAtUtc"],
  ]) {
    const d = e.dispatchEvents[index],
      r = e.receiptEvents[index];
    if (
      d.action !== action ||
      d.attempt !== 1 ||
      d.outcome !== "ACCEPTED" ||
      d.severity !== severity ||
      d.priority !== priority ||
      d.testLabelVerified !== true ||
      !/^[a-f0-9]{64}$/.test(d.payloadSha256) ||
      !utc(d.providerAcceptedAtUtc) ||
      d.dispatchedAtUtc !== e.timestamps[sentField] ||
      r.receivedAtUtc !== e.timestamps[receiptField] ||
      r.action !== action ||
      r.verified !== true ||
      r.verificationMethod !==
        (live
          ? emailAcceptance(e.provider).toUpperCase()
          : e.provider === "local-email-capture"
            ? "LOCAL_FILE_READBACK"
            : "LOCAL_HTTP_READBACK") ||
      r.providerIncidentRef !== e.resolve.triggerProviderIncidentRef ||
      !utc(r.capturedAtUtc) ||
      !id(r.evidenceRef)
    )
      fail("EVIDENCE_INCOMPLETE");
  }
  for (const [event, field] of [
    ["SEEN", "humanReceiptAtUtc"],
    ["ACK", "acknowledgedAtUtc"],
  ]) {
    const entries = e.humanEvents.filter((h) => h.event === event);
    if (
      entries.length !== 1 ||
      entries[0].occurredAtUtc !== e.timestamps[field] ||
      !utc(entries[0].capturedAtUtc) ||
      entries[0].recordingMethod !== "operator_recorded_acknowledgement"
    )
      fail("EVIDENCE_INCOMPLETE");
  }
  if (
    !Number.isSafeInteger(e.localTargetsMs?.receiptToAcknowledgement) ||
    e.localTargetsMs.receiptToAcknowledgement <= 0 ||
    (!live &&
      Date.parse(e.timestamps.acknowledgedAtUtc) -
        Date.parse(e.timestamps.deliveryAtUtc) >
        e.localTargetsMs.receiptToAcknowledgement)
  )
    fail("EVIDENCE_INCOMPLETE");
  if (live) {
    try {
      validateLiveAckEvidence(e, {
        primary: e.email?.primary_recipient,
        backup: e.email?.backup_recipient,
      });
    } catch {
      fail("EVIDENCE_INCOMPLETE");
    }
    const events = e.email?.transportEvents;
    if (
      !["smtp", "resend"].includes(e.provider) ||
      !Array.isArray(events) ||
      e.humanEvents.some(
        (h) =>
          !["primary-recipient", "backup-recipient"].includes(h.actorRef) ||
          !id(h.identityEvidenceRef),
      ) ||
      events.some(
        (t) =>
          t.provider !== e.provider ||
          t.drill_id !== e.runId ||
          t.correlation_key !== e.correlationId ||
          t.transport_result !==
            (e.provider === "resend" ? "RESEND_ACCEPTED" : "SMTP_ACCEPTED") ||
          (e.provider === "resend" &&
            (t.api_result !== "RESEND_ACCEPTED" ||
              ![200, 201].includes(t.http_status) ||
              typeof t.provider_message_id !== "string" ||
              !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
                t.provider_message_id,
              ))) ||
          t.ambiguity_state !== "NONE" ||
          !utc(t.server_accept_timestamp),
      ) ||
      !events.some(
        (t) =>
          t.classification === "trigger" &&
          t.server_accept_timestamp === e.timestamps.deliveryAtUtc,
      ) ||
      !events.some(
        (t) =>
          t.classification === "resolve" &&
          t.server_accept_timestamp === e.timestamps.resolveReceiptAtUtc,
      )
    )
      fail("EVIDENCE_INCOMPLETE");
  }
  if (e.provider === "local-email-capture") {
    const mail = e.email;
    if (
      !mail ||
      mail.synthetic !== true ||
      mail.real !== false ||
      mail.transport_result !== "LOCAL_CAPTURE_ONLY" ||
      mail.trigger_send_timestamp !== e.timestamps.deliveryAtUtc ||
      mail.resolve_timestamp !== e.timestamps.resolveReceiptAtUtc ||
      mail.primary_ack_timestamp !== e.timestamps.acknowledgedAtUtc ||
      mail.provider_message_id !== "capture:trigger:" + e.runId ||
      mail.resolve_message_id !== "capture:resolve:" + e.runId ||
      !mail.email_from ||
      !mail.primary_recipient ||
      !mail.backup_recipient ||
      mail.backup_independent !== (mail.email_from !== mail.backup_recipient)
    )
      fail("EVIDENCE_INCOMPLETE");
  }
  return true;
}

export class OnCallDrill {
  #config;
  #provider;
  #auditPath;
  #now;
  #e;
  #index = 0;
  #busy = false;
  #failed = false;
  #persistence;
  #phaseStatus = "IDLE";
  #phaseResultAt = null;
  #restoring = false;
  constructor(
    config,
    {
      provider,
      auditPath,
      now = () => new Date().toISOString(),
      persistence,
      restoreToken,
    } = {},
  ) {
    this.#config = structuredClone({
      mode: "DRY_RUN",
      environment: "synthetic",
      severity: "critical",
      priority: "high",
      timeoutMs: config?.mode === "LIVE_DRILL" ? ONCALL_PHASE_TIMEOUT_MS : 3000,
      ackDeadlineMs: 300000,
      ...config,
    });
    this.#provider = provider;
    this.#auditPath = auditPath;
    this.#now = now;
    this.#persistence = persistence;
    const live = this.#config.mode === "LIVE_DRILL";
    if (live && !persistence) fail("STATE_MISSING");
    this.#restoring = restoreToken === RESTORE_TOKEN;
    const template = JSON.parse(
      readFileSync(
        new URL(
          "../docs/operations-acceptance/human-on-call-evidence-template.json",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    this.#e = {
      ...template,
      schemaVersion: 2,
      recordKind: live
        ? "HUMAN_ON_CALL_LIVE_DRILL"
        : "HUMAN_ON_CALL_LOCAL_VALIDATION",
      evidenceType: live ? "human drill" : "synthetic test",
      mode: live ? "LIVE_DRILL" : "DRY_RUN",
      synthetic: !live,
      real: live,
      requestedMode: ["DRY_RUN", "LIVE", "LIVE_DRILL"].includes(
        this.#config.mode,
      )
        ? this.#config.mode
        : "INVALID",
      environment: live ? "drill" : "synthetic",
      provider: id(provider?.id) ? provider.id : null,
      providerScope: live
        ? "external"
        : provider?.scope === "loopback"
          ? "loopback"
          : null,
      runId: id(config.drillId) ? config.drillId : null,
      correlationId: id(config.correlationKey) ? config.correlationKey : null,
      incidentKey: id(config.correlationKey) ? config.correlationKey : null,
      executionStatus: "NOT_EXECUTED",
      result: "NOT_EXECUTED",
      timestamps: {
        triggerAtUtc: null,
        deliveryAtUtc: null,
        humanReceiptAtUtc: null,
        acknowledgedAtUtc: null,
        diagnosisAtUtc: null,
        responseAtUtc: null,
        resolveAtUtc: null,
        resolveReceiptAtUtc: null,
      },
      phases: [],
      errors: [],
      operationalStatuses: { ...STATUS },
      localTargetsMs: {
        receiptToAcknowledgement: Number.isSafeInteger(
          this.#config.ackDeadlineMs,
        )
          ? this.#config.ackDeadlineMs
          : null,
      },
      resume: {
        resumed: false,
        resume_count: 0,
        previous_phase: null,
        resumed_at: null,
        state_version: 0,
        recovery_reason: null,
        events: [],
      },
    };
    if (!this.#restoring) {
      try {
        mkdirSync(dirname(auditPath), { recursive: true });
        writeFileSync(auditPath, "", { flag: "wx", mode: 0o600 });
      } catch {
        fail("AUDIT_UNAVAILABLE");
      }
      this.#save();
    }
  }
  static async resume(
    config,
    { provider, persistence, now = () => new Date().toISOString() } = {},
  ) {
    if (!persistence) fail("STATE_MISSING");
    const loaded = persistence.load({
      run_id: config.drillId,
      drill_id: config.drillId,
      mode: config.mode ?? "DRY_RUN",
      provider: provider?.id,
      environment: config.environment ?? "synthetic",
      correlation_key: config.correlationKey,
    });
    const state = loaded.state;
    if (state.terminal_status !== "ACTIVE") fail("RUN_TERMINAL");
    if (
      state.phase_status === "STARTED" &&
      loaded.tail.some((r) => r.type === "DRILL_FAILED")
    )
      fail("RECOVERY_REQUIRES_REVIEW");
    const runner = new OnCallDrill(
      {
        ...config,
        localValidation: true,
        mode: state.mode,
        liveApproval: state.live_approval,
        environment: state.environment,
        severity: "critical",
        priority: "high",
        timeoutMs: state.settings.timeout_ms,
        ackDeadlineMs: state.settings.ack_deadline_ms,
      },
      {
        provider,
        auditPath: persistence.auditPath,
        persistence,
        now,
        restoreToken: RESTORE_TOKEN,
      },
    );
    runner.#e = structuredClone(state.evidence);
    runner.#index = state.completed_phases.length;
    runner.#failed = false;
    runner.#phaseStatus = state.phase_status;
    runner.#phaseResultAt = state.phase_result_at_utc ?? null;
    const resumedAt = now();
    if (
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(resumedAt) ||
      !Number.isFinite(Date.parse(resumedAt))
    )
      fail("INVALID_CLOCK");
    const previousPhase = state.current_phase;
    const event = {
      previous_phase: previousPhase,
      resumed_at: resumedAt,
      state_version: state.state_version + 1,
      recovery_reason: "PROCESS_INTERRUPTED",
    };
    runner.#e.resume = {
      resumed: true,
      resume_count: state.resume_count + 1,
      previous_phase: previousPhase,
      resumed_at: resumedAt,
      state_version: state.state_version + 1,
      recovery_reason: event.recovery_reason,
      events: [...runner.#e.resume.events, event],
    };
    runner.#audit({ type: "DRILL_RESUMED", ...event });
    runner.#save();
    if (runner.#phaseStatus === "SUCCEEDED") runner.#completeRecoveredPhase();
    const ack = loaded.tail.filter((r) => r.type === "DRILL_HUMAN_ACK").at(-1);
    if (
      runner.phase === "HUMAN_ACK" &&
      state.phase_status === "STARTED" &&
      ack
    ) {
      await runner.humanAck({
        correlationKey: ack.correlationId,
        kind: ack.kind,
        actorRef: ack.actorRef,
        evidenceRef: ack.evidenceRef,
        receiptConfirmed: true,
        receiptAtUtc: ack.receiptAtUtc,
        acknowledgedAtUtc: ack.acknowledgedAtUtc,
        diagnosisAtUtc: ack.diagnosisAtUtc ?? undefined,
        responseAtUtc: ack.responseAtUtc ?? undefined,
        recoveredFromAudit: true,
        recipient: ack.recipient,
        identityConfirmed: ack.identityConfirmed,
        runId: state.run_id,
      });
    }
    return runner;
  }
  get evidence() {
    return structuredClone({
      ...this.#e,
      ...(this.#provider?.emailEvidence
        ? { email: this.#provider.emailEvidence(this.#e) }
        : {}),
    });
  }
  get phase() {
    return this.#failed ? "FAILED" : (PHASES[this.#index] ?? "COMPLETED");
  }
  #snapshot(status = this.#phaseStatus) {
    const next = PHASES[this.#index] ?? "COMPLETED";
    return {
      run_id: this.#e.runId,
      drill_id: this.#e.runId,
      mode: this.#e.mode,
      provider: this.#e.provider,
      environment: this.#e.environment,
      correlation_key: this.#e.correlationId,
      provider_incident_id:
        this.#e.receiptEvents[0]?.providerIncidentRef ?? null,
      current_phase: next,
      completed_phases: this.#e.phases.map((p) => p.phase),
      phase_status: status,
      phase_result_at_utc: status === "SUCCEEDED" ? this.#phaseResultAt : null,
      timestamps: structuredClone(this.#e.timestamps),
      synthetic: this.#e.synthetic,
      real: this.#e.real,
      ...(this.#e.mode === "LIVE_DRILL"
        ? { live_approval: this.#config.liveApproval }
        : {}),
      evidence_status: this.#e.result,
      terminal_status: this.#failed
        ? "ABORTED"
        : this.#index === PHASES.length
          ? "FINALIZED"
          : "ACTIVE",
      failure_reason: this.#e.errors.at(-1)?.code ?? null,
      settings: {
        timeout_ms: this.#config.timeoutMs,
        ack_deadline_ms: this.#config.ackDeadlineMs,
      },
      retry_count: 0,
      resumed: this.#e.resume.resumed,
      resume_count: this.#e.resume.resume_count,
      previous_phase: this.#e.resume.previous_phase,
      resumed_at: this.#e.resume.resumed_at,
      recovery_reason: this.#e.resume.recovery_reason,
      resume_events: structuredClone(this.#e.resume.events),
      evidence: this.evidence,
    };
  }
  #save(status = this.#phaseStatus) {
    if (this.#persistence)
      this.#e.resume.state_version = this.#persistence.save(
        this.#snapshot(status),
      );
  }
  #completeRecoveredPhase() {
    if (
      this.#phaseStatus !== "SUCCEEDED" ||
      !this.#phaseResultAt ||
      !utc(this.#phaseResultAt)
    )
      fail("STATE_PHASES_INVALID");
    const record = {
      phase: this.phase,
      result: "PASS",
      atUtc: this.#phaseResultAt,
    };
    if (this.phase === "EVIDENCE_FINALIZATION") {
      const candidate = this.evidence;
      candidate.phases.push(record);
      validateDrillEvidence(candidate);
    }
    this.#audit({ type: "DRILL_PHASE_COMPLETED_AFTER_RESUME", ...record });
    this.#e.phases.push(record);
    this.#index++;
    this.#phaseStatus = "IDLE";
    this.#phaseResultAt = null;
    this.#save();
  }
  #time() {
    const t = this.#now();
    if (!utc(t)) fail("INVALID_CLOCK");
    return t;
  }
  #audit(record) {
    try {
      appendAudit(this.#auditPath, {
        runId: this.#e.runId,
        correlationId: this.#e.correlationId,
        ...record,
      });
    } catch {
      fail("AUDIT_UNAVAILABLE");
    }
  }
  async #step(phase, action, validateInput) {
    // A preparation is not a failed drill: reject execution before audit/state writes.
    if (
      this.#e.mode === "LIVE_DRILL" &&
      this.#config.liveApproval?.send_approved === false
    )
      fail("LIVE_APPROVAL_REQUIRED");
    // Concurrent calls are rejected without corrupting an in-flight audit.
    if (this.#busy || this.#failed || this.#index === PHASES.length)
      fail("INVALID_TRANSITION");
    this.#busy = true;
    let validatingInput = false;
    try {
      if (this.#failed || this.phase !== phase) fail("INVALID_TRANSITION");
      // Only read-only input validation is recoverable. Once the phase starts,
      // evidence, provider and persistence failures remain terminal.
      validatingInput = true;
      validateInput?.();
      validatingInput = false;
      this.#audit({ type: "DRILL_PHASE_STARTED", phase, atUtc: this.#time() });
      this.#phaseStatus = "STARTED";
      this.#save();
      await action();
      this.#phaseStatus = "SUCCEEDED";
      this.#phaseResultAt = this.#time();
      this.#save();
      const record = { phase, result: "PASS", atUtc: this.#phaseResultAt };
      this.#audit({ type: "DRILL_PHASE_COMPLETED", ...record });
      this.#e.phases.push(record);
      this.#index++;
      this.#phaseStatus = "IDLE";
      this.#phaseResultAt = null;
      this.#save();
    } catch (error) {
      if (
        validatingInput &&
        [
          "HUMAN_ACK_MISSING",
          "HUMAN_ACK_INVALID",
          "HUMAN_ACK_LATE",
          "CORRELATION_MISMATCH",
          "OUTSIDE_DRILL_WINDOW",
          "EXPLICIT_SEND_SWITCH_REQUIRED",
          "LIVE_APPROVAL_REQUIRED",
        ].includes(error?.message)
      )
        throw error;
      this.#failed = true;
      this.#e.executionStatus = "ABORTED";
      this.#e.result = "FAIL";
      const record = { phase, code: safeCode(error) };
      this.#e.errors.push(record);
      this.#audit({ type: "DRILL_FAILED", ...record });
      this.#save();
      throw new Error(record.code);
    } finally {
      this.#busy = false;
    }
    return this.evidence;
  }
  async #call(method, value) {
    const controller = new AbortController();
    let timer;
    try {
      return await Promise.race([
        Promise.resolve().then(() =>
          this.#provider[method](value, { signal: controller.signal }),
        ),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new Error("TIMEOUT_UNKNOWN"));
          }, this.#config.timeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  precheck() {
    return this.#step(
      "PRECHECK",
      () => {},
      () => checkPreconditions(this.#config, this.#provider),
    );
  }
  async trigger() {
    return this.#step("TRIGGER", async () => {
      if (
        this.#config.mode !== "LIVE_DRILL" &&
        this.#config.localValidation !== true
      )
        fail("INVALID_CONFIGURATION");
      this.#e.executionStatus = "RUNNING";
      await this.#dispatch("trigger");
    });
  }
  async #dispatch(action) {
    const actionName = action.toUpperCase();
    const existing = this.#e.dispatchEvents.find(
      (entry) => entry.action === actionName,
    );
    if (existing) {
      if (
        !this.#restoring ||
        this.#phaseStatus !== "STARTED" ||
        existing.outcome !== "PENDING"
      )
        fail("RECOVERY_REQUIRES_REVIEW");
      let receipt;
      try {
        receipt = await this.#call(
          action === "trigger" ? "getReceipt" : "getResolveReceipt",
          this.#config.correlationKey,
        );
      } catch {
        fail("RECOVERY_DELIVERY_UNKNOWN");
      }
      if (
        !receipt ||
        receipt.accepted !== true ||
        receipt.correlationId !== this.#config.correlationKey ||
        receipt.incidentKey !== this.#config.correlationKey ||
        receipt.eventAction !== action ||
        receipt.payloadSha256 !== existing.payloadSha256 ||
        !id(receipt.providerIncidentRef) ||
        !utc(receipt.receivedAt) ||
        receipt.evidenceType !==
          (this.#e.mode === "LIVE_DRILL"
            ? emailAcceptance(this.#e.provider)
            : "local_provider_receipt")
      )
        fail("RECOVERY_DELIVERY_UNKNOWN");
      existing.outcome = "ACCEPTED";
      existing.providerAcceptedAtUtc = receipt.receivedAt;
      existing.providerMessageRef = receipt.provider_message_id ?? null;
      this.#audit({
        type: "DRILL_DISPATCH_RECONCILED",
        action: actionName,
        payloadSha256: existing.payloadSha256,
        providerIncidentRef: receipt.providerIncidentRef,
      });
      this.#save();
      return;
    }
    const at = this.#time();
    const payload = createNotification({
      timestamp: at,
      classification: "STALE_PIPELINE",
      correlationId: this.#config.correlationKey,
      eventAction: action,
      context:
        this.#e.mode === "LIVE_DRILL"
          ? "TEST/DRILL ONLY. No real Production incident."
          : "TEST/DRILL ONLY. Local synthetic validation. No real Production incident.",
    });
    const event = {
      action: action.toUpperCase(),
      attempt: 1,
      correlationId: payload.correlationId,
      dispatchedAtUtc: at,
      payloadSha256: createHash("sha256")
        .update(JSON.stringify(payload))
        .digest("hex"),
      routeRef:
        this.#e.mode === "LIVE_DRILL"
          ? `approved-${this.#e.provider}`
          : "local-loopback",
      recipientSetRef:
        this.#e.mode === "LIVE_DRILL"
          ? "approved-primary"
          : "synthetic-receiver",
      severity: payload.severity,
      priority: payload.priority,
      testLabelVerified: true,
      egressEvidenceRef: null,
      providerAcceptedAtUtc: null,
      providerMessageRef: null,
      providerIncidentRef: null,
      outcome: "PENDING",
      evidenceRef: `local:${action}`,
    };
    this.#e.dispatchEvents.push(event);
    this.#e.timestamps[action === "trigger" ? "triggerAtUtc" : "resolveAtUtc"] =
      at;
    this.#audit({ type: "DRILL_DISPATCH_ATTEMPT", ...event });
    this.#save("STARTED");
    try {
      const response = await this.#call(action, payload);
      event.providerMessageRef = response?.provider_message_id ?? null;
      event.outcome = "ACCEPTED";
      event.providerAcceptedAtUtc = this.#time();
    } catch (error) {
      event.outcome = [
        "TIMEOUT_UNKNOWN",
        "SMTP_OPERATOR_REVIEW_REQUIRED",
        "RESEND_OPERATOR_REVIEW_REQUIRED",
      ].includes(error?.message)
        ? "TIMEOUT_UNKNOWN"
        : "FAILED";
      if (
        [
          "TIMEOUT_UNKNOWN",
          "SMTP_OPERATOR_REVIEW_REQUIRED",
          "RESEND_OPERATOR_REVIEW_REQUIRED",
          "SMTP_TRANSPORT_FAILED",
          "RESEND_TRANSPORT_FAILED",
        ].includes(error?.message)
      )
        throw error;
      fail(action === "trigger" ? "TRIGGER_FAILED" : "RESOLVE_FAILED");
    } finally {
      this.#audit({ type: "DRILL_DISPATCH_RESULT", ...event });
    }
  }
  async #receipt(action) {
    const receipt = await this.#call(
      action === "trigger" ? "getReceipt" : "getResolveReceipt",
      this.#config.correlationKey,
    );
    if (!receipt) fail("RECEIPT_MISSING");
    if (
      receipt.correlationId !== this.#config.correlationKey ||
      receipt.incidentKey !== this.#config.correlationKey ||
      (action === "resolve" &&
        receipt.providerIncidentRef !==
          this.#e.receiptEvents[0].providerIncidentRef)
    )
      fail("CORRELATION_MISMATCH");
    const dispatch = this.#e.dispatchEvents.find(
      (e) => e.action === action.toUpperCase(),
    );
    if (
      receipt.accepted !== true ||
      !id(receipt.providerIncidentRef) ||
      receipt.eventAction !== action ||
      !utc(receipt.receivedAt) ||
      receipt.incidentCount !== 1 ||
      receipt.evidenceType !==
        (this.#e.mode === "LIVE_DRILL"
          ? emailAcceptance(this.#e.provider)
          : "local_provider_receipt") ||
      (receipt.payloadSha256 !== undefined &&
        receipt.payloadSha256 !== dispatch.payloadSha256) ||
      Date.parse(receipt.receivedAt) < Date.parse(dispatch.dispatchedAtUtc) ||
      Date.parse(receipt.receivedAt) > Date.parse(this.#time())
    )
      fail("RECEIPT_INVALID");
    this.#e.receiptEvents.push({
      action: action.toUpperCase(),
      correlationId: receipt.correlationId,
      providerMessageRef: receipt.provider_message_id ?? null,
      providerIncidentRef: receipt.providerIncidentRef,
      receiptPointRef:
        this.#e.mode === "LIVE_DRILL"
          ? emailAcceptance(this.#e.provider).replaceAll("_", "-")
          : "local-loopback",
      receivedAtUtc: receipt.receivedAt,
      capturedAtUtc: this.#time(),
      verificationMethod:
        this.#e.mode === "LIVE_DRILL"
          ? emailAcceptance(this.#e.provider).toUpperCase()
          : this.#provider.id === "local-email-capture"
            ? "LOCAL_FILE_READBACK"
            : "LOCAL_HTTP_READBACK",
      verified: true,
      evidenceRef: `local:${action}:receipt`,
    });
    this.#e.timestamps[
      action === "trigger" ? "deliveryAtUtc" : "resolveReceiptAtUtc"
    ] = receipt.receivedAt;
    this.#audit({
      type: "DRILL_PROVIDER_RECEIPT",
      ...this.#e.receiptEvents.at(-1),
    });
    return receipt;
  }
  deliveryReceipt() {
    return this.#step("DELIVERY_RECEIPT", () => this.#receipt("trigger"));
  }
  #validateHumanAckInput(input) {
    if (!input) fail("HUMAN_ACK_MISSING");
    const {
      correlationKey,
      kind,
      actorRef,
      evidenceRef,
      receiptConfirmed,
      receiptAtUtc,
      acknowledgedAtUtc,
      diagnosisAtUtc,
      responseAtUtc,
    } = input;
    if (correlationKey !== this.#config.correlationKey)
      fail("CORRELATION_MISMATCH");
    if (
      kind !==
        (this.#e.mode === "LIVE_DRILL" ? "human_ack" : "synthetic_human_ack") ||
      receiptConfirmed !== true ||
      !id(actorRef) ||
      !id(evidenceRef) ||
      !utc(receiptAtUtc) ||
      !utc(acknowledgedAtUtc) ||
      Date.parse(receiptAtUtc) < Date.parse(this.#e.timestamps.deliveryAtUtc) ||
      Date.parse(acknowledgedAtUtc) < Date.parse(receiptAtUtc) ||
      Date.parse(acknowledgedAtUtc) > Date.parse(this.#time())
    )
      fail("HUMAN_ACK_INVALID");
    for (const t of [diagnosisAtUtc, responseAtUtc])
      if (
        t !== undefined &&
        (!utc(t) ||
          Date.parse(t) < Date.parse(acknowledgedAtUtc) ||
          Date.parse(t) > Date.parse(this.#time()))
      )
        fail("HUMAN_ACK_INVALID");
    const backupAck = actorRef === "backup-recipient";
    if (backupAck && this.#e.mode !== "LIVE_DRILL") fail("HUMAN_ACK_INVALID");
    if (this.#e.mode === "LIVE_DRILL") {
      if (typeof this.#provider?.validateHumanAck !== "function")
        fail("PROVIDER_CAPABILITY_MISSING");
      this.#provider.validateHumanAck(input);
    } else this.#provider?.validatePrimaryAck?.(input);
    const escalation = this.evidence.email?.transportEvents?.find(
      (event) => event.classification === "escalation",
    );
    if (
      backupAck &&
      (!escalation ||
        Date.parse(receiptAtUtc) <
          Date.parse(escalation.server_accept_timestamp))
    )
      fail("HUMAN_ACK_INVALID");
    if (!backupAck && escalation) fail("HUMAN_ACK_INVALID");
    if (
      !backupAck &&
      Date.parse(acknowledgedAtUtc) -
        Date.parse(this.#e.timestamps.deliveryAtUtc) >
        this.#config.ackDeadlineMs
    )
      fail("HUMAN_ACK_LATE");
  }
  humanAck(input) {
    return this.#step(
      "HUMAN_ACK",
      () => {
        const {
          correlationKey,
          kind,
          actorRef,
          evidenceRef,
          receiptAtUtc,
          acknowledgedAtUtc,
          diagnosisAtUtc,
          responseAtUtc,
        } = input;
        const backupAck = actorRef === "backup-recipient";
        Object.assign(this.#e.timestamps, {
          humanReceiptAtUtc: receiptAtUtc,
          acknowledgedAtUtc,
          diagnosisAtUtc: diagnosisAtUtc ?? null,
          responseAtUtc: responseAtUtc ?? null,
        });
        for (const [event, occurredAtUtc] of [
          ["SEEN", receiptAtUtc],
          ["ACK", acknowledgedAtUtc],
          ["DIAGNOSIS", diagnosisAtUtc],
          ["REPAIR_START", responseAtUtc],
        ]) {
          if (!occurredAtUtc) continue;
          this.#e.humanEvents.push({
            event,
            actorRef,
            identityEvidenceRef:
              this.#e.mode === "LIVE_DRILL" ? evidenceRef : null,
            correlationId: correlationKey,
            occurredAtUtc,
            capturedAtUtc: this.#time(),
            channelRef:
              this.#e.mode === "LIVE_DRILL"
                ? "email-operator"
                : "local-operator",
            evidenceRef,
            ackKind: kind,
            ...(this.#e.mode === "LIVE_DRILL"
              ? {
                  runId: this.#e.runId,
                  recipient: input.recipient,
                  identityConfirmed: input.identityConfirmed,
                  ackPath: backupAck
                    ? "backup_ack_after_escalation"
                    : "primary_ack",
                }
              : {}),
            recordingMethod: "operator_recorded_acknowledgement",
          });
        }
        this.#audit({
          type: input.recoveredFromAudit
            ? "DRILL_HUMAN_ACK_RECONCILED"
            : "DRILL_HUMAN_ACK",
          correlationId: this.#config.correlationKey,
          kind,
          actorRef,
          ...(this.#e.mode === "LIVE_DRILL"
            ? {
                recipient: input.recipient,
                identityConfirmed: input.identityConfirmed,
              }
            : {}),
          receiptAtUtc,
          acknowledgedAtUtc,
          evidenceRef,
          diagnosisAtUtc: diagnosisAtUtc ?? null,
          responseAtUtc: responseAtUtc ?? null,
        });
        if (this.#e.mode === "LIVE_DRILL")
          Object.assign(
            this.#e,
            liveAckFields(this.evidence, this.#config.liveApproval),
          );
      },
      () => this.#validateHumanAckInput(input),
    );
  }
  async escalate() {
    if (
      this.#busy ||
      this.phase !== "HUMAN_ACK" ||
      !["smtp", "resend"].includes(this.#provider?.id)
    )
      fail("INVALID_TRANSITION");
    this.#busy = true;
    try {
      this.#audit({ type: "DRILL_ESCALATION_REQUESTED", atUtc: this.#time() });
      const receipt = await this.#call("escalate", null);
      this.#audit({
        type: "DRILL_ESCALATION_RESULT",
        outcome: receipt ? "ACCEPTED" : "NOT_REQUIRED",
      });
      this.#save();
      return this.evidence;
    } catch (error) {
      this.#audit({ type: "DRILL_ESCALATION_REVIEW", code: safeCode(error) });
      this.#save();
      throw new Error(safeCode(error));
    } finally {
      this.#busy = false;
    }
  }
  resolve(key) {
    return this.#step("RESOLVE", async () => {
      if (key !== this.#config.correlationKey) fail("CORRELATION_MISMATCH");
      if (this.#e.mode === "LIVE_DRILL")
        validateLiveAckEvidence(this.evidence, this.#config.liveApproval);
      await this.#dispatch("resolve");
    });
  }
  resolveReceipt() {
    return this.#step("RESOLVE_RECEIPT", async () => {
      const receipt = await this.#receipt("resolve");
      Object.assign(this.#e.resolve, {
        resolveDispatchedAtUtc: this.#e.timestamps.resolveAtUtc,
        resolveReceivedAtUtc: receipt.receivedAt,
        triggerProviderIncidentRef:
          this.#e.receiptEvents[0].providerIncidentRef,
        resolveProviderIncidentRef: receipt.providerIncidentRef,
        sameIncidentVerified: true,
        incidentCountBeforeTrigger: 0,
        incidentCountAfterResolve: 1,
        additionalIncidentCount: 0,
        searchScopeRef: "local-receiver-process-only",
        searchEvidenceRef: "local:resolve:receipt",
        result: "PASSED",
      });
    });
  }
  finalize() {
    return this.#step("EVIDENCE_FINALIZATION", () => {
      const candidate = this.evidence;
      candidate.result = "PASS";
      candidate.executionStatus = "COMPLETED";
      candidate.phases.push({
        phase: "EVIDENCE_FINALIZATION",
        result: "PASS",
        atUtc: this.#time(),
      });
      validateDrillEvidence(candidate);
      const t = this.#e.timestamps;
      Object.assign(this.#e.metricsMs, {
        triggerToReceipt:
          Date.parse(t.deliveryAtUtc) - Date.parse(t.triggerAtUtc),
        triggerToAcknowledgement:
          Date.parse(t.acknowledgedAtUtc) - Date.parse(t.triggerAtUtc),
        triggerToDiagnosis: t.diagnosisAtUtc
          ? Date.parse(t.diagnosisAtUtc) - Date.parse(t.triggerAtUtc)
          : null,
        acknowledgementToDiagnosis: t.diagnosisAtUtc
          ? Date.parse(t.diagnosisAtUtc) - Date.parse(t.acknowledgedAtUtc)
          : null,
        resolveToReceipt:
          Date.parse(t.resolveReceiptAtUtc) - Date.parse(t.resolveAtUtc),
      });
      this.#e.result = "PASS";
      this.#e.executionStatus = "COMPLETED";
    });
  }
}
