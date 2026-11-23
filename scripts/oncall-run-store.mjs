import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { z } from "zod";
import { validateLiveAckEvidence } from "./oncall-ack-evidence.mjs";
import {
  PHASES,
  STATUS,
  validateDrillEvidence,
  emailAcceptance,
} from "./oncall-drill.mjs";
import { RESEND_PREPARED_DRILLS } from "./oncall-resend-prepared-drill.mjs";
import { resendBinding } from "./oncall-resend-config.mjs";

const fail = (code) => {
  throw new Error(code);
};
const identifier = z.string().regex(/^[A-Za-z0-9._:-]{1,120}$/);
const runId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,99}$/);
const utc = z
  .string()
  .refine(
    (v) =>
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) &&
      Number.isFinite(Date.parse(v)) &&
      new Date(v).toISOString() === v,
  );
const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const digest = (value) =>
  createHash("sha256").update(value).digest("hex");
const canonical = (value) =>
  JSON.stringify(value, (_, v) =>
    v && !Array.isArray(v) && typeof v === "object"
      ? Object.fromEntries(
          Object.entries(v).sort(([a], [b]) => a.localeCompare(b)),
        )
      : v,
  );
export const seal = (data) => ({ data, sha256: digest(canonical(data)) });
export function readSealed(file) {
  try {
    if (lstatSync(file).isSymbolicLink()) fail("STATE_PATH_INVALID");
    const item = JSON.parse(readFileSync(file, "utf8"));
    if (
      Object.keys(item).sort().join() !== "data,sha256" ||
      item.sha256 !== digest(canonical(item.data))
    )
      fail("STATE_INTEGRITY_FAILED");
    return item;
  } catch {
    fail("STATE_INTEGRITY_FAILED");
  }
}

// New immutable file per revision. A partial .tmp is never a committed state.
export function atomicWrite(file, value, { beforeRename } = {}) {
  if (existsSync(file)) fail("STATE_IMMUTABLE");
  const temp = `${file}.${randomUUID()}.tmp`;
  let fd;
  try {
    fd = openSync(temp, "wx", 0o600);
    writeFileSync(fd, JSON.stringify(value) + "\n");
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    beforeRename?.();
    renameSync(temp, file);
    // Windows does not expose POSIX directory fsync through Node. No power-loss claim.
    if (process.platform !== "win32") {
      const dirFd = openSync(dirname(file), "r");
      try {
        fsyncSync(dirFd);
      } finally {
        closeSync(dirFd);
      }
    }
  } finally {
    if (fd !== undefined) closeSync(fd);
    if (existsSync(temp)) unlinkSync(temp);
  }
}

const resumeEvent = z
  .object({
    previous_phase: z.enum(PHASES),
    resumed_at: utc,
    state_version: z.number().int().positive(),
    recovery_reason: z.literal("PROCESS_INTERRUPTED"),
  })
  .strict();
const stateSchema = z
  .object({
    schema_version: z.literal(1),
    state_version: z.number().int().positive(),
    previous_sha256: hash.nullable(),
    run_id: runId,
    drill_id: runId,
    mode: z.enum(["DRY_RUN", "LIVE_DRILL"]),
    live_approval: z
      .object({
        send_approved: z.boolean(),
        reference: identifier,
        provider_confirmed: z.literal(true),
        provider_binding: hash,
        from: z.email(),
        primary: z.email(),
        backup: z.email(),
        window_confirmed: z.boolean(),
        window_start: utc.nullable(),
        window_end: utc.nullable(),
      })
      .strict()
      .optional(),
    provider: identifier,
    environment: z.enum(["synthetic", "drill"]),
    correlation_key: identifier,
    provider_incident_id: identifier.nullable(),
    current_phase: z.enum([...PHASES, "COMPLETED"]),
    completed_phases: z.array(z.enum(PHASES)),
    phase_status: z.enum(["IDLE", "STARTED", "SUCCEEDED"]),
    phase_result_at_utc: utc.nullable(),
    timestamps: z.record(z.string(), utc.nullable()),
    synthetic: z.boolean(),
    real: z.boolean(),
    evidence_status: z.enum(["NOT_EXECUTED", "PASS", "FAIL"]),
    terminal_status: z.enum(["ACTIVE", "FINALIZED", "ABORTED"]),
    failure_reason: identifier.nullable(),
    settings: z
      .object({
        timeout_ms: z.number().int().min(1).max(30000),
        ack_deadline_ms: z.number().int().positive(),
      })
      .strict(),
    retry_count: z.literal(0),
    resumed: z.boolean(),
    resume_count: z.number().int().nonnegative(),
    previous_phase: z.enum(PHASES).nullable(),
    resumed_at: utc.nullable(),
    recovery_reason: z.literal("PROCESS_INTERRUPTED").nullable(),
    resume_events: z.array(resumeEvent),
    evidence: z.record(z.string(), z.unknown()),
    audit_bytes: z.number().int().nonnegative(),
    audit_sha256: hash,
  })
  .strict();

export function validateRunState(input) {
  const parsed = stateSchema.safeParse(input);
  if (!parsed.success) fail("STATE_SCHEMA_INVALID");
  const s = parsed.data,
    e = s.evidence,
    n = s.completed_phases.length;
  const live = s.mode === "LIVE_DRILL";
  if (
    s.synthetic !== !live ||
    s.real !== live ||
    (live &&
      (!s.live_approval ||
        !["smtp", "resend"].includes(s.provider) ||
        s.settings.ack_deadline_ms !== 300000)) ||
    (!live && s.live_approval)
  )
    fail("STATE_SCHEMA_INVALID");
  if (live) {
    const a = s.live_approval;
    const approved =
      a.send_approved &&
      a.window_confirmed &&
      a.window_start !== null &&
      a.window_end !== null;
    const prepared =
      !a.send_approved &&
      !a.window_confirmed &&
      a.window_start === null &&
      a.window_end === null;
    if (!approved && !prepared) fail("STATE_SCHEMA_INVALID");
    const preparedPlan = RESEND_PREPARED_DRILLS.find(
      (plan) => plan.drill_id === s.run_id,
    );
    if (
      preparedPlan &&
      (s.correlation_key !== preparedPlan.correlation_key ||
        s.provider !== preparedPlan.provider ||
        s.settings.ack_deadline_ms !== preparedPlan.ack_deadline_ms ||
        a.provider_binding !==
          resendBinding({
            from: preparedPlan.from,
            primary: preparedPlan.primary,
            backup: preparedPlan.backup,
          }) ||
        (approved &&
          (a.reference !== preparedPlan.approval_reference ||
            a.window_start !== preparedPlan.window_start ||
            a.window_end !== preparedPlan.window_end ||
            a.from !== preparedPlan.from ||
            a.primary !== preparedPlan.primary ||
            a.backup !== preparedPlan.backup)) ||
        (prepared &&
          (a.reference !== preparedPlan.preparation_reference ||
            a.from !== preparedPlan.from ||
            a.primary !== preparedPlan.primary ||
            a.backup !== preparedPlan.backup)))
    )
      fail("STATE_BINDING_CHANGED");
    // An unapproved preparation can only be inspected/resumed, never executed.
    if (
      prepared &&
      (s.provider !== "resend" ||
        s.current_phase !== "PRECHECK" ||
        s.phase_status !== "IDLE" ||
        n !== 0 ||
        s.terminal_status !== "ACTIVE" ||
        s.evidence_status !== "NOT_EXECUTED" ||
        s.failure_reason !== null ||
        e.executionStatus !== "NOT_EXECUTED" ||
        ![
          e.dispatchEvents,
          e.receiptEvents,
          e.humanEvents,
          e.errors,
          e.email?.transportEvents,
        ].every((events) => Array.isArray(events) && events.length === 0) ||
        Object.values(s.timestamps).some((value) => value !== null))
    )
      fail("STATE_EVIDENCE_INVALID");
  }
  if (
    s.run_id !== s.drill_id ||
    n > PHASES.length ||
    s.completed_phases.some((p, i) => p !== PHASES[i]) ||
    s.current_phase !== (PHASES[n] ?? "COMPLETED") ||
    e.runId !== s.run_id ||
    e.correlationId !== s.correlation_key ||
    e.incidentKey !== s.correlation_key ||
    e.provider !== s.provider ||
    e.environment !== s.environment ||
    s.environment !== (live ? "drill" : "synthetic") ||
    e.mode !== s.mode ||
    e.requestedMode !== s.mode ||
    e.synthetic !== !live ||
    e.real !== live ||
    e.providerScope !== (live ? "external" : "loopback") ||
    e.recordKind !==
      (live ? "HUMAN_ON_CALL_LIVE_DRILL" : "HUMAN_ON_CALL_LOCAL_VALIDATION") ||
    e.schemaVersion !== 2 ||
    e.evidenceType !== (live ? "human drill" : "synthetic test") ||
    e.operationalStatuses?.human !== STATUS.human ||
    e.operationalStatuses?.operational !== STATUS.operational ||
    canonical(e.timestamps) !== canonical(s.timestamps) ||
    e.result !== s.evidence_status ||
    !Array.isArray(e.phases) ||
    e.phases.length !== n ||
    e.phases.some(
      (p, i) =>
        p.phase !== PHASES[i] ||
        p.result !== "PASS" ||
        !utc.safeParse(p.atUtc).success,
    ) ||
    ![e.dispatchEvents, e.receiptEvents, e.humanEvents, e.errors].every(
      Array.isArray,
    )
  )
    fail("STATE_EVIDENCE_INVALID");
  if (
    (s.terminal_status === "FINALIZED") !== (n === PHASES.length) ||
    (s.terminal_status === "ABORTED") !== (e.result === "FAIL") ||
    (s.terminal_status === "ABORTED") !== (s.failure_reason !== null) ||
    (s.terminal_status === "FINALIZED" &&
      (s.phase_status !== "IDLE" || e.result !== "PASS")) ||
    (s.phase_status === "SUCCEEDED") !== (s.phase_result_at_utc !== null)
  )
    fail("STATE_PHASES_INVALID");
  if (s.failure_reason === "WINDOW_EXPIRED_INCOMPLETE") {
    const close = e.operatorClose;
    if (
      s.terminal_status !== "ABORTED" ||
      s.current_phase !== "HUMAN_ACK" ||
      s.phase_status !== "IDLE" ||
      e.executionStatus !== "ABORTED" ||
      e.result !== "FAIL" ||
      !close ||
      close.reason !== "WINDOW_EXPIRED_NO_VALID_ACK" ||
      !utc.safeParse(close.closedAtUtc).success ||
      Date.parse(close.closedAtUtc) <
        Date.parse(s.live_approval?.window_end ?? "") ||
      close.triggerProviderAccepted !== true ||
      close.primaryDeliveryObservedManually !== true ||
      close.validPrimaryAckPersisted !== false ||
      close.escalationPerformed !== false ||
      close.backupAckPersisted !== false ||
      close.resolvePersisted !== false ||
      close.windowExpired !== true ||
      close.noSendAfterWindowClose !== true ||
      close.drillSuccessEvidence !== false ||
      close.confirmationSource !== "operator-confirmation" ||
      e.errors.at(-1)?.phase !== "HUMAN_ACK" ||
      e.errors.at(-1)?.code !== "WINDOW_EXPIRED_INCOMPLETE" ||
      e.dispatchEvents.length !== 1 ||
      e.dispatchEvents[0]?.action !== "TRIGGER" ||
      e.dispatchEvents[0]?.outcome !== "ACCEPTED" ||
      (e.email?.transportEvents ?? []).some((event) =>
        ["escalation", "resolve"].includes(event.classification),
      ) ||
      e.humanEvents.some((event) => event.event === "ACK") ||
      e.dispatchEvents.some((event) => event.action === "RESOLVE") ||
      e.receiptEvents.some((event) => event.action === "RESOLVE")
    )
      fail("STATE_EVIDENCE_INVALID");
  } else if (e.operatorClose !== undefined) {
    fail("STATE_EVIDENCE_INVALID");
  }
  const effective = n + (s.phase_status === "SUCCEEDED" ? 1 : 0);
  if (
    e.dispatchEvents.some(
      (d, i) =>
        d.action !== ["TRIGGER", "RESOLVE"][i] ||
        d.correlationId !== s.correlation_key ||
        d.attempt !== 1 ||
        !hash.safeParse(d.payloadSha256).success ||
        !utc.safeParse(d.dispatchedAtUtc).success,
    ) ||
    e.dispatchEvents.length > (n >= 4 ? 2 : n >= 1 ? 1 : 0) ||
    e.receiptEvents.length !== (effective >= 6 ? 2 : effective >= 3 ? 1 : 0) ||
    e.receiptEvents.some(
      (r, i) =>
        r.action !== ["TRIGGER", "RESOLVE"][i] ||
        r.correlationId !== s.correlation_key ||
        r.verified !== true ||
        r.verificationMethod !==
          (live
            ? emailAcceptance(s.provider).toUpperCase()
            : s.provider === "local-email-capture"
              ? "LOCAL_FILE_READBACK"
              : "LOCAL_HTTP_READBACK") ||
        !identifier.safeParse(r.providerIncidentRef).success ||
        !utc.safeParse(r.receivedAtUtc).success,
    )
  )
    fail("STATE_EVIDENCE_INVALID");
  for (const [threshold, index, sent, received] of [
    [2, 0, "triggerAtUtc", "deliveryAtUtc"],
    [5, 1, "resolveAtUtc", "resolveReceiptAtUtc"],
  ]) {
    if (effective >= threshold) {
      const d = e.dispatchEvents[index];
      if (
        !d ||
        d.outcome !== "ACCEPTED" ||
        d.dispatchedAtUtc !== s.timestamps[sent] ||
        !utc.safeParse(d.providerAcceptedAtUtc).success
      )
        fail("STATE_EVIDENCE_MISSING");
    }
    if (
      effective >= threshold + 1 &&
      e.receiptEvents[index]?.receivedAtUtc !== s.timestamps[received]
    )
      fail("STATE_EVIDENCE_MISSING");
  }
  if (
    s.provider_incident_id !==
      (e.receiptEvents[0]?.providerIncidentRef ?? null) ||
    e.receiptEvents.some(
      (r) => r.providerIncidentRef !== s.provider_incident_id,
    )
  )
    fail("STATE_CORRELATION_INVALID");
  if (effective >= 4) {
    for (const [event, key] of [
      ["SEEN", "humanReceiptAtUtc"],
      ["ACK", "acknowledgedAtUtc"],
    ]) {
      const events = e.humanEvents.filter((h) => h.event === event);
      if (events.length !== 1 || events[0].occurredAtUtc !== s.timestamps[key])
        fail("STATE_EVIDENCE_MISSING");
    }
    if (
      e.humanEvents.some(
        (h) =>
          h.ackKind !== (live ? "human_ack" : "synthetic_human_ack") ||
          h.correlationId !== s.correlation_key,
      ) ||
      (!live &&
        Date.parse(s.timestamps.acknowledgedAtUtc) -
          Date.parse(s.timestamps.deliveryAtUtc) >
          s.settings.ack_deadline_ms)
    )
      fail("STATE_EVIDENCE_INVALID");
    if (live) {
      try {
        validateLiveAckEvidence(e, s.live_approval);
      } catch {
        fail("STATE_EVIDENCE_INVALID");
      }
    }
  } else if (e.humanEvents.length && s.terminal_status !== "ABORTED")
    fail("STATE_EVIDENCE_INVALID");
  if (
    s.resume_count !== s.resume_events.length ||
    s.resumed !== s.resume_count > 0 ||
    (s.resume_count === 0 &&
      [s.previous_phase, s.resumed_at, s.recovery_reason].some(
        (v) => v !== null,
      )) ||
    (s.resume_count > 0 &&
      ["previous_phase", "resumed_at", "recovery_reason"].some(
        (k) => s[k] !== s.resume_events.at(-1)[k],
      )) ||
    canonical(e.resume) !==
      canonical({
        resumed: s.resumed,
        resume_count: s.resume_count,
        previous_phase: s.previous_phase,
        resumed_at: s.resumed_at,
        state_version: s.state_version,
        recovery_reason: s.recovery_reason,
        events: s.resume_events,
      })
  )
    fail("STATE_RESUME_INVALID");
  if (effective >= PHASES.length) {
    const full = structuredClone(e);
    if (n < PHASES.length)
      full.phases.push({
        phase: "EVIDENCE_FINALIZATION",
        result: "PASS",
        atUtc: s.phase_result_at_utc,
      });
    validateDrillEvidence(full);
  }
  return s;
}

function safeTree(path) {
  if (lstatSync(path).isSymbolicLink()) fail("STATE_PATH_INVALID");
  if (lstatSync(path).isDirectory())
    for (const name of readdirSync(path)) safeTree(join(path, name));
}

export class RunStore {
  #directory;
  #nonce;
  #head = null;
  #state = null;
  constructor(base, id, { create = false, readOnly = false } = {}) {
    if (!runId.safeParse(id).success) fail("RUN_ID_INVALID");
    const root = resolve(base);
    if (create) mkdirSync(root, { recursive: true });
    if (!existsSync(root)) fail("RUN_UNKNOWN");
    if (realpathSync(root) !== root) fail("STATE_PATH_INVALID");
    this.#directory = join(root, id);
    if (create) {
      try {
        mkdirSync(this.#directory);
        mkdirSync(join(this.#directory, "checkpoints"));
      } catch {
        fail("RUN_ALREADY_EXISTS");
      }
    }
    if (!existsSync(this.#directory)) fail("RUN_UNKNOWN");
    safeTree(this.#directory);
    if (!readOnly) this.#lock();
  }
  get directory() {
    return this.#directory;
  }
  get auditPath() {
    return join(this.#directory, "audit.jsonl");
  }
  #lock() {
    const gate = join(this.#directory, "lock-gate");
    try {
      mkdirSync(gate);
    } catch {
      fail("RUN_LOCKED");
    }
    try {
      const file = join(this.#directory, "run.lock");
      if (existsSync(file)) {
        let prior;
        try {
          prior = JSON.parse(readFileSync(file, "utf8"));
        } catch {
          fail("RUN_LOCK_INVALID");
        }
        if (!Number.isSafeInteger(prior.pid) || prior.pid < 1)
          fail("RUN_LOCK_INVALID");
        try {
          process.kill(prior.pid, 0);
          fail("RUN_LOCKED");
        } catch (error) {
          if (error.code !== "ESRCH") fail("RUN_LOCKED");
        }
        unlinkSync(file);
      }
      this.#nonce = randomUUID();
      writeFileSync(
        file,
        JSON.stringify({ pid: process.pid, nonce: this.#nonce }),
        { flag: "wx", mode: 0o600 },
      );
    } finally {
      rmSync(gate, { recursive: true });
    }
  }
  close() {
    if (!this.#nonce) return;
    const file = join(this.#directory, "run.lock");
    if (JSON.parse(readFileSync(file, "utf8")).nonce !== this.#nonce)
      fail("RUN_LOCK_INVALID");
    unlinkSync(file);
    this.#nonce = null;
  }
  load(expected = {}) {
    safeTree(this.#directory);
    const files = readdirSync(join(this.#directory, "checkpoints"))
      .filter((n) => n.endsWith(".json"))
      .sort();
    if (!files.length) fail("STATE_MISSING");
    let previous = null,
      initial;
    for (let i = 0; i < files.length; i++) {
      if (files[i] !== `${String(i + 1).padStart(8, "0")}.json`)
        fail("STATE_CHAIN_INVALID");
      const sealed = readSealed(join(this.#directory, "checkpoints", files[i]));
      const s = validateRunState(sealed.data);
      if (
        s.state_version !== i + 1 ||
        s.previous_sha256 !== (previous?.sha256 ?? null)
      )
        fail("STATE_CHAIN_INVALID");
      initial ??= s;
      for (const k of [
        "run_id",
        "drill_id",
        "mode",
        "provider",
        "environment",
        "correlation_key",
        "settings",
      ])
        if (canonical(s[k]) !== canonical(initial[k]))
          fail("STATE_BINDING_CHANGED");
      if (canonical(s.live_approval) !== canonical(initial.live_approval)) {
        const preparedPlan = RESEND_PREPARED_DRILLS.find(
          (plan) => plan.drill_id === initial.run_id,
        );
        const isOneTimeWindowApproval =
          i > 0 &&
          previous?.data.live_approval?.send_approved === false &&
          preparedPlan &&
          initial.live_approval?.send_approved === false &&
          s.live_approval?.send_approved === true &&
          s.live_approval?.reference === preparedPlan.approval_reference &&
          s.live_approval?.window_start === preparedPlan.window_start &&
          s.live_approval?.window_end === preparedPlan.window_end &&
          s.live_approval?.from === initial.live_approval.from &&
          s.live_approval?.primary === initial.live_approval.primary &&
          s.live_approval?.backup === initial.live_approval.backup &&
          s.live_approval?.provider_binding ===
            initial.live_approval.provider_binding;
        const approvalRemainsImmutable =
          i > 1 &&
          canonical(s.live_approval) ===
            canonical(previous?.data.live_approval);
        if (!isOneTimeWindowApproval && !approvalRemainsImmutable)
          fail("STATE_BINDING_CHANGED");
      }
      if (previous) {
        const prior = previous.data;
        const phaseAdvance =
          s.completed_phases.length - prior.completed_phases.length;
        const resumeAdvance = s.resume_count - prior.resume_count;
        const allowedPhaseStatus =
          (prior.phase_status === "IDLE" &&
            ["IDLE", "STARTED"].includes(s.phase_status)) ||
          (prior.phase_status === "STARTED" &&
            ["STARTED", "SUCCEEDED"].includes(s.phase_status)) ||
          (prior.phase_status === "SUCCEEDED" &&
            s.phase_status === "SUCCEEDED");
        if (
          prior.terminal_status !== "ACTIVE" ||
          phaseAdvance < 0 ||
          phaseAdvance > 1 ||
          resumeAdvance < 0 ||
          resumeAdvance > 1 ||
          (phaseAdvance === 1 && prior.phase_status !== "SUCCEEDED") ||
          (phaseAdvance === 0 && !allowedPhaseStatus) ||
          (resumeAdvance === 1 && phaseAdvance !== 0)
        )
          fail("STATE_CHAIN_INVALID");
      }
      previous = sealed;
    }
    const state = previous.data;
    if (state.run_id !== this.#directory.split(sep).at(-1))
      fail("STATE_BINDING_CHANGED");
    for (const [key, value] of Object.entries(expected))
      if (state[key] !== value) fail("RESUME_BINDING_MISMATCH");
    let bytes;
    try {
      bytes = readFileSync(this.auditPath);
    } catch {
      fail("STATE_AUDIT_MISSING");
    }
    if (
      bytes.length < state.audit_bytes ||
      digest(bytes.subarray(0, state.audit_bytes)) !== state.audit_sha256
    )
      fail("STATE_AUDIT_INVALID");
    const preparedPlan = RESEND_PREPARED_DRILLS.find(
      (plan) => plan.drill_id === initial.run_id,
    );
    if (
      preparedPlan &&
      initial.live_approval?.send_approved === false &&
      state.live_approval?.send_approved === true
    ) {
      let approvalEvents;
      try {
        approvalEvents = bytes
          .subarray(initial.audit_bytes, state.audit_bytes)
          .toString()
          .split("\n")
          .filter(Boolean)
          .map(JSON.parse)
          .filter((event) => event.type === "DRILL_WINDOW_APPROVED");
      } catch {
        fail("STATE_AUDIT_INVALID");
      }
      if (
        approvalEvents.length !== 1 ||
        approvalEvents[0].runId !== state.run_id ||
        approvalEvents[0].correlationId !== state.correlation_key ||
        approvalEvents[0].approvalReference !==
          preparedPlan.approval_reference ||
        approvalEvents[0].windowStartUtc !== preparedPlan.window_start ||
        approvalEvents[0].windowEndUtc !== preparedPlan.window_end
      )
        fail("STATE_AUDIT_INVALID");
    }
    let tail;
    try {
      tail = bytes
        .subarray(state.audit_bytes)
        .toString()
        .split("\n")
        .filter(Boolean)
        .map(JSON.parse);
    } catch {
      fail("STATE_AUDIT_INVALID");
    }
    if (
      tail.some(
        (r) =>
          r.runId !== state.run_id ||
          r.correlationId !== state.correlation_key ||
          r.type === "DRILL_FAILED" ||
          r.type === "DRILL_INCOMPLETE_CLOSED",
      )
    )
      fail("STATE_AUDIT_INVALID");
    let closeRecords;
    try {
      closeRecords = bytes
        .toString()
        .split("\n")
        .filter(Boolean)
        .map(JSON.parse)
        .filter((event) => event.type === "DRILL_INCOMPLETE_CLOSED");
    } catch {
      fail("STATE_AUDIT_INVALID");
    }
    if (state.failure_reason === "WINDOW_EXPIRED_INCOMPLETE") {
      const close = state.evidence.operatorClose;
      const record = closeRecords[0];
      if (
        closeRecords.length !== 1 ||
        record.runId !== state.run_id ||
        record.correlationId !== state.correlation_key ||
        record.reason !== close.reason ||
        record.closedAtUtc !== close.closedAtUtc ||
        record.primaryDeliveryObservedManually !== true ||
        record.noSendAfterWindowClose !== true
      )
        fail("STATE_AUDIT_INVALID");
    } else if (closeRecords.length) {
      fail("STATE_AUDIT_INVALID");
    }
    if (
      tail.some(
        (r) =>
          r.type === "DRILL_DISPATCH_ATTEMPT" &&
          !state.evidence.dispatchEvents.some(
            (d) => d.action === r.action && d.payloadSha256 === r.payloadSha256,
          ),
      )
    )
      fail("RECOVERY_UNCERTAIN_INTENT");
    this.#head = previous.sha256;
    this.#state = state;
    return { state: structuredClone(state), tail };
  }
  loadForTransport() {
    if (!this.#nonce) fail("RUN_LOCK_REQUIRED");
    const lock = JSON.parse(
      readFileSync(join(this.#directory, "run.lock"), "utf8"),
    );
    if (lock.nonce !== this.#nonce) fail("RUN_LOCK_INVALID");
    return this.load().state;
  }
  save(snapshot) {
    if (!this.#nonce) fail("RUN_LOCK_REQUIRED");
    if (
      this.#state?.terminal_status !== undefined &&
      this.#state.terminal_status !== "ACTIVE"
    )
      fail("RUN_TERMINAL");
    const auditFd = openSync(this.auditPath, "r+");
    try {
      fsyncSync(auditFd);
    } finally {
      closeSync(auditFd);
    }
    const bytes = readFileSync(this.auditPath);
    const state = {
      ...snapshot,
      schema_version: 1,
      state_version: (this.#state?.state_version ?? 0) + 1,
      previous_sha256: this.#head,
      audit_bytes: bytes.length,
      audit_sha256: digest(bytes),
    };
    state.evidence.resume.state_version = state.state_version;
    validateRunState(state);
    const sealed = seal(state);
    atomicWrite(
      join(
        this.#directory,
        "checkpoints",
        `${String(state.state_version).padStart(8, "0")}.json`,
      ),
      sealed,
    );
    this.#state = state;
    this.#head = sealed.sha256;
    return state.state_version;
  }
  cleanup({ discardLocal = false, discardFinalizedLocal = false } = {}) {
    const { state } = this.load();
    if (state.mode === "LIVE_DRILL") fail("EVIDENCE_RETENTION_REQUIRED");
    if (!this.#nonce) fail("RUN_LOCK_REQUIRED");
    if (
      state.terminal_status === "FINALIZED"
        ? !discardFinalizedLocal
        : !discardLocal
    )
      fail("EVIDENCE_RETENTION_REQUIRED");
    const path = realpathSync(this.#directory),
      base = realpathSync(dirname(this.#directory));
    if (path !== this.#directory || !path.startsWith(base + sep))
      fail("STATE_PATH_INVALID");
    safeTree(path);
    this.close();
    // No recursive shell command; only this validated local run directory.
    rmSync(path, { recursive: true });
  }
}
