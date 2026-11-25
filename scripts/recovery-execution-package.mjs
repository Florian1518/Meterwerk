import { createHash } from "node:crypto";
import { z } from "zod";

// Pure offline validation. References are attestations, not provider verification.
const ref = z
  .string()
  .min(3)
  .max(256)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:/@-]*$/)
  .refine(
    (v) =>
      !/(placeholder|blocked|unknown|changeme|example|dummy|<|>|\bTBD\b|\bTODO\b|^none$|^null$|^pending$|^n\/a$)/i.test(
        v,
      ),
  )
  .refine((v) => !v.includes("://"));
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const utc = z.string().datetime({ precision: 3 });
const yes = z.literal(true);
const no = z.literal(false);
const obj = z.strictObject;
const artifact = obj({ ref, sha256: hash });
export const phases = [
  "PREFLIGHT",
  "SOURCE_VALIDATION",
  "TARGET_VALIDATION",
  "RESTORE_START",
  "RESTORE_COMPLETION",
  "SCHEMA_MIGRATION",
  "APPLICATION_CONNECTIVITY",
  "INTEGRITY_VALIDATION",
  "BUSINESS_VALIDATION",
  "CLEANUP",
];
const phaseMap = (shape) =>
  obj(Object.fromEntries(phases.map((p) => [p, shape])));

export const planSchema = obj({
  runId: ref,
  environment: z.literal("staging-recovery"),
  dataScope: z.literal("non-production-synthetic-data"),
  candidateSha: z.string().regex(/^[a-f0-9]{40}$/),
  planRevisionSha: z.string().regex(/^[a-f0-9]{40}$/),
  source: obj({
    mode: z.enum(["full-backup", "snapshot", "pitr"]),
    environment: z.literal("staging"),
    providerRef: ref,
    accountRef: ref,
    regionRef: ref,
    resourceRef: ref,
    versionRef: ref,
    manifest: artifact,
    archiveSha256: hash,
    sizeBytes: z.number().int().positive(),
    backupAtUtc: utc,
    selectedRecoveryPointAtUtc: utc,
    expectedDataStateRef: ref,
    commitJournalRef: ref,
    clientAckJournalRef: ref,
    encryptionKeyRef: ref,
    verificationEvidence: artifact,
    verifiedAtUtc: utc,
    integrityVerified: yes,
    encrypted: yes,
    customerDataAbsent: yes,
    walCoverageEvidence: artifact.nullable(),
  }),
  target: obj({
    targetRef: ref,
    hostRef: ref,
    accountRef: ref,
    regionRef: ref,
    projectName: z.string().regex(/^meterwerk-recovery-[a-z0-9-]{3,40}$/),
    databaseName: z.string().regex(/^meterwerk_recovery_[a-z0-9_]{3,32}$/),
    databaseHostRef: ref,
    attachmentTargetRef: ref,
    mqttTargetRef: ref,
    networkRef: ref,
    activeStagingTargetRef: ref,
    productionTargetRef: ref,
    environment: z.literal("staging-recovery"),
    isolated: yes,
    dedicatedHost: yes,
    emptyDatabaseConfirmed: yes,
    trafficClosed: yes,
    productionAccessDenied: yes,
    activeStagingAccessDenied: yes,
    outboundNotificationsDenied: yes,
    inventoryEvidence: artifact,
    isolationEvidence: artifact,
    configuration: artifact,
    configurationReviewRef: ref,
    images: obj(
      Object.fromEntries(
        ["db", "web", "worker", "migration", "mqtt"].map((k) => [
          k,
          z.string().regex(/^[\w./:-]+@sha256:[a-f0-9]{64}$/),
        ]),
      ),
    ),
  }),
  principal: obj({
    principalRef: ref,
    contractUserId: ref,
    authorizationRef: ref,
    startsAtUtc: utc,
    expiresAtUtc: utc,
    temporary: yes,
    admin: no,
    productionAccess: no,
    defaultCredentials: no,
    auditEnabled: yes,
    sourceResourceRef: ref,
    targetResourceRef: ref,
    permissions: z
      .array(
        z.enum([
          "source:read-version",
          "source:decrypt",
          "target:restore",
          "target:migrate",
          "target:service-operate",
          "target:validate",
          "target:cleanup-run-resources",
        ]),
      )
      .length(7),
    providerPermissionMapping: artifact,
    leastPrivilegeEvidence: artifact,
    auditDestinationRef: ref,
    revocationProcedureRef: ref,
  }),
  operation: obj({
    changeOwnerRef: ref,
    operatorRef: ref,
    reviewerRef: ref,
    observerRef: ref,
    windowStartAtUtc: utc,
    windowEndAtUtc: utc,
    rollbackProcedure: artifact,
    abortProcedure: artifact,
    cleanupProcedure: artifact,
    cleanupInventoryRef: ref,
    evidenceStoreRef: ref,
    accessPolicyRef: ref,
    retentionDays: z.number().int().min(90),
    // Provider-specific executable commands are external inputs. Local phase
    // procedures are separately referenced below and are not execution evidence.
    commands: phaseMap(artifact.nullable()),
    procedures: phaseMap(artifact),
    businessChecks: artifact,
    integrityQueries: artifact,
    measurementProcedure: artifact,
    rtoStart: z.literal("incident-declared"),
    rtoEnd: z.literal("business-restored-after-stability"),
    rpoTargetSeconds: z.literal(300),
    rtoTargetSeconds: z.literal(14400),
    stabilitySeconds: z.number().int().positive(),
    maximumClockUncertaintyMs: z.number().int().nonnegative(),
    provisioningScope: z.enum([
      "included-after-incident",
      "preprovisioned-target-explicitly-excluded",
    ]),
    clockEvidence: artifact,
    loadProfile: artifact,
  }),
});
const approvalSchema = obj({
  ref,
  approvedByRef: ref,
  approvedAtUtc: utc,
  planSha256: hash,
});
export const approvalNames = [
  "source",
  "target",
  "principal",
  "change",
  "cleanup",
  "reviewer",
];
const approvalsSchema = obj(
  Object.fromEntries(approvalNames.map((k) => [k, approvalSchema])),
);
const eventSchema = obj({
  status: z.enum(["NOT_RUN", "PASS", "FAIL", "ABORTED"]),
  startedAtUtc: utc.nullable(),
  endedAtUtc: utc.nullable(),
  operatorRef: ref.nullable(),
  reviewerRef: ref.nullable(),
  sourceRef: ref.nullable(),
  targetRef: ref.nullable(),
  command: artifact.nullable(),
  exitCode: z.number().int().nullable(),
  logs: z.array(artifact),
  providerEvidence: z.array(artifact),
  reviewRef: ref.nullable(),
  reviewedAtUtc: utc.nullable(),
});
export const measurementSchema = obj({
  incidentReferenceAtUtc: utc,
  restoredFrontierAtUtc: utc,
  restoreStartedAtUtc: utc,
  restoreCompletedAtUtc: utc,
  applicationReadyAtUtc: utc,
  integrityCompletedAtUtc: utc,
  businessValidatedAtUtc: utc,
  stabilityStartedAtUtc: utc,
  businessRestoredAtUtc: utc,
  cleanupStartedAtUtc: utc,
  cleanupCompletedAtUtc: utc,
  clockUncertaintyMs: z.number().int().nonnegative(),
  lostAcknowledgedProbeCount: z.number().int().nonnegative(),
  referenceEvidence: artifact,
  frontierEvidence: artifact,
  acknowledgedProbeEvidence: artifact,
  restorationEvidence: artifact,
  clockEvidence: artifact,
});
export const packageSchema = obj({
  schemaVersion: z.literal(2),
  recordKind: z.literal("STAGING_RECOVERY_EXECUTION_PACKAGE"),
  executionStatus: z.enum(["NOT_EXECUTED", "RUNNING", "ABORTED", "COMPLETED"]),
  result: z.enum(["BLOCKED", "NOT_ASSESSED", "FAIL", "PASS"]),
  plan: planSchema,
  approvals: approvalsSchema,
  phases: phaseMap(eventSchema),
  measurements: measurementSchema.nullable(),
  cleanup: obj({
    resourceDisposition: artifact,
    principalRevocation: artifact,
    plaintextDisposal: artifact,
    evidenceRetention: artifact,
  }).nullable(),
});
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, canonical(value[k])]),
    );
  return value;
}
export function planSha256(plan) {
  return createHash("sha256")
    .update(JSON.stringify(canonical(plan)))
    .digest("hex");
}
function unsafe(value) {
  if (typeof value === "string")
    return /(?:postgres(?:ql)?:\/\/|https?:\/\/[^\s]*@|-----BEGIN .*PRIVATE KEY|\b(?:password|token|secret)=)/i.test(
      value,
    );
  if (Array.isArray(value)) return value.some(unsafe);
  return (
    value &&
    typeof value === "object" &&
    Object.entries(value).some(
      ([k, v]) =>
        /^(password|secret|token|credentials|databaseUrl|privateKey|accessKey)$/i.test(
          k,
        ) || unsafe(v),
    )
  );
}

/** No environment, network, child process, writes or execution capability. */
export function preflightRecoveryPackage(input, now = new Date()) {
  const missing = [];
  const check = (ok, code) => {
    if (!ok) missing.push(code);
  };
  if (unsafe(input))
    return {
      status: "BLOCKED",
      executionStatus: "NOT_EXECUTED",
      missing: ["SECRET_VALUES_FORBIDDEN"],
    };
  const parsed = packageSchema.safeParse(input);
  if (!parsed.success) {
    const schemaMissing = parsed.error.issues.map(
      (i) => `${i.path.join(".") || "package"}:REQUIRED_OR_INVALID`,
    );
    const externalCommands = phases
      .filter((name) => input?.plan?.operation?.commands?.[name] == null)
      .map(
        (name) =>
          `plan.operation.commands.${name}:EXTERNAL_EXECUTION_COMMAND_REQUIRED`,
      );
    return {
      status: "BLOCKED",
      executionStatus: "NOT_EXECUTED",
      missing: [...new Set([...schemaMissing, ...externalCommands])],
    };
  }
  const { plan: p, approvals, phases: evidence } = parsed.data;
  const digest = planSha256(p);
  for (const name of phases)
    check(
      p.operation.commands[name] !== null,
      `plan.operation.commands.${name}:EXTERNAL_EXECUTION_COMMAND_REQUIRED`,
    );
  const time = now.getTime(),
    start = Date.parse(p.operation.windowStartAtUtc),
    end = Date.parse(p.operation.windowEndAtUtc);
  check(
    Number.isFinite(time) && start < end && time >= start && time < end,
    "EXECUTION_WINDOW_NOT_OPEN",
  );
  check(
    Date.parse(p.principal.startsAtUtc) <= start &&
      Date.parse(p.principal.expiresAtUtc) >= end,
    "PRINCIPAL_MUST_COVER_EXECUTION_WINDOW",
  );
  check(
    p.operation.operatorRef !== p.operation.reviewerRef,
    "INDEPENDENT_REVIEWER_REQUIRED",
  );
  check(
    p.target.targetRef !== p.source.resourceRef &&
      p.target.targetRef !== p.target.activeStagingTargetRef &&
      p.target.targetRef !== p.target.productionTargetRef,
    "TARGET_RESOURCE_COLLISION",
  );
  check(
    p.principal.sourceResourceRef === p.source.resourceRef &&
      p.principal.targetResourceRef === p.target.targetRef,
    "PRINCIPAL_RESOURCE_BINDING_MISMATCH",
  );
  check(
    new Set(p.principal.permissions).size === 7,
    "EXACT_MINIMAL_PERMISSION_SET_REQUIRED",
  );
  check(
    Date.parse(p.source.backupAtUtc) <= Date.parse(p.source.verifiedAtUtc) &&
      Date.parse(p.source.verifiedAtUtc) <= time &&
      Date.parse(p.source.selectedRecoveryPointAtUtc) <= time,
    "SOURCE_TIMELINE_INVALID",
  );
  check(
    p.source.mode !== "pitr" || p.source.walCoverageEvidence !== null,
    "PITR_COMPLETE_BASE_WAL_EVIDENCE_REQUIRED",
  );
  check(
    !["full-backup", "snapshot"].includes(p.source.mode) ||
      Date.parse(p.source.selectedRecoveryPointAtUtc) <=
        Date.parse(p.source.backupAtUtc),
    "FULL_BACKUP_RECOVERY_POINT_AFTER_CAPTURE",
  );
  for (const name of approvalNames) {
    check(
      approvals[name].planSha256 === digest,
      `APPROVAL_${name.toUpperCase()}_PLAN_BINDING_MISMATCH`,
    );
    check(
      Date.parse(approvals[name].approvedAtUtc) <= time &&
        Date.parse(approvals[name].approvedAtUtc) <= start,
      `APPROVAL_${name.toUpperCase()}_MUST_PRECEDE_WINDOW`,
    );
  }
  check(
    approvals.change.approvedByRef === p.operation.changeOwnerRef,
    "CHANGE_OWNER_MISMATCH",
  );
  check(
    approvals.reviewer.approvedByRef === p.operation.reviewerRef,
    "REVIEWER_APPROVAL_MISMATCH",
  );
  check(
    input.executionStatus === "NOT_EXECUTED" &&
      input.result === "BLOCKED" &&
      input.measurements === null &&
      input.cleanup === null,
    "START_ONLY_FROM_UNEXECUTED_STATE",
  );
  check(
    Object.values(evidence).every(
      (e) =>
        e.status === "NOT_RUN" &&
        Object.entries(e).every(
          ([k, v]) =>
            k === "status" ||
            v === null ||
            (Array.isArray(v) && v.length === 0),
        ),
    ),
    "START_EVIDENCE_MUST_BE_EMPTY",
  );
  return {
    status: missing.length ? "BLOCKED" : "READY FOR REAL RECOVERY",
    executionStatus: "NOT_EXECUTED",
    planSha256: digest,
    missing,
    scope: "OFFLINE_ATTESTATION_VALIDATION_ONLY_NO_EXECUTION",
  };
}

export function calculateRecoveryMeasurements(input) {
  const m = measurementSchema.parse(input);
  const t = (key) => Date.parse(m[key]);
  const order = [
    "incidentReferenceAtUtc",
    "restoreStartedAtUtc",
    "restoreCompletedAtUtc",
    "applicationReadyAtUtc",
    "integrityCompletedAtUtc",
    "businessValidatedAtUtc",
    "stabilityStartedAtUtc",
    "businessRestoredAtUtc",
    "cleanupStartedAtUtc",
    "cleanupCompletedAtUtc",
  ];
  if (
    t("restoredFrontierAtUtc") > t("incidentReferenceAtUtc") ||
    order.some((key, i) => i > 0 && t(key) < t(order[i - 1]))
  )
    throw new Error("MEASUREMENT_TIMELINE_INVALID");
  const delta = (a, b) => (t(b) - t(a)) / 1000;
  return {
    rpoSeconds: delta("restoredFrontierAtUtc", "incidentReferenceAtUtc"),
    rtoSeconds: delta("incidentReferenceAtUtc", "businessRestoredAtUtc"),
    restoreDurationSeconds: delta(
      "restoreStartedAtUtc",
      "restoreCompletedAtUtc",
    ),
    preRestoreSeconds: delta("incidentReferenceAtUtc", "restoreStartedAtUtc"),
    postRestoreValidationSeconds: delta(
      "restoreCompletedAtUtc",
      "businessRestoredAtUtc",
    ),
    stabilitySeconds: delta("stabilityStartedAtUtc", "businessRestoredAtUtc"),
    cleanupSeconds: delta("cleanupStartedAtUtc", "cleanupCompletedAtUtc"),
    uncertaintyBoundSeconds: (2 * m.clockUncertaintyMs) / 1000,
    acceptance: "NOT_ASSESSED",
  };
}

/** Evidence completeness only; never upgrades operational acceptance. */
export function validateCompletedRecoveryEvidence(input, now = new Date()) {
  const data = packageSchema.parse(input);
  if (
    data.executionStatus !== "COMPLETED" ||
    data.result !== "PASS" ||
    !data.measurements ||
    !data.cleanup
  )
    throw new Error("COMPLETED_REAL_EVIDENCE_REQUIRED");
  const reset = structuredClone(data);
  reset.executionStatus = "NOT_EXECUTED";
  reset.result = "BLOCKED";
  reset.measurements = null;
  reset.cleanup = null;
  for (const p of phases) reset.phases[p] = emptyPhase();
  const gate = preflightRecoveryPackage(
    reset,
    new Date(data.measurements.incidentReferenceAtUtc),
  );
  if (gate.status !== "READY FOR REAL RECOVERY")
    throw new Error("APPROVED_START_EVIDENCE_INVALID");
  let previousEnd = Date.parse(data.measurements.incidentReferenceAtUtc);
  for (const name of phases) {
    const e = data.phases[name];
    if (
      e.status !== "PASS" ||
      !e.startedAtUtc ||
      !e.endedAtUtc ||
      Date.parse(e.startedAtUtc) < previousEnd ||
      Date.parse(e.endedAtUtc) < Date.parse(e.startedAtUtc) ||
      e.operatorRef !== data.plan.operation.operatorRef ||
      e.reviewerRef !== data.plan.operation.reviewerRef ||
      e.sourceRef !== data.plan.source.resourceRef ||
      e.targetRef !== data.plan.target.targetRef ||
      e.exitCode !== 0 ||
      !e.reviewRef ||
      !e.reviewedAtUtc ||
      Date.parse(e.reviewedAtUtc) < Date.parse(e.endedAtUtc) ||
      !Number.isFinite(now.getTime()) ||
      Date.parse(e.reviewedAtUtc) > now.getTime() ||
      e.logs.length === 0 ||
      JSON.stringify(e.command) !==
        JSON.stringify(data.plan.operation.commands[name])
    )
      throw new Error(`PHASE_${name}_INCOMPLETE_OR_FAILED`);
    if (
      ["SOURCE_VALIDATION", "TARGET_VALIDATION", "CLEANUP"].includes(name) &&
      e.providerEvidence.length === 0
    )
      throw new Error(`PHASE_${name}_PROVIDER_EVIDENCE_REQUIRED`);
    previousEnd = Date.parse(e.endedAtUtc);
  }
  const metrics = calculateRecoveryMeasurements(data.measurements);
  for (const [key, phase, field] of [
    ["restoreStartedAtUtc", "RESTORE_START", "startedAtUtc"],
    ["restoreCompletedAtUtc", "RESTORE_COMPLETION", "endedAtUtc"],
    ["applicationReadyAtUtc", "APPLICATION_CONNECTIVITY", "endedAtUtc"],
    ["integrityCompletedAtUtc", "INTEGRITY_VALIDATION", "endedAtUtc"],
    ["businessRestoredAtUtc", "BUSINESS_VALIDATION", "endedAtUtc"],
    ["cleanupStartedAtUtc", "CLEANUP", "startedAtUtc"],
    ["cleanupCompletedAtUtc", "CLEANUP", "endedAtUtc"],
  ])
    if (data.measurements[key] !== data.phases[phase][field])
      throw new Error("MEASUREMENT_PHASE_BINDING_MISMATCH");
  if (
    Date.parse(data.measurements.cleanupCompletedAtUtc) >
      Date.parse(data.plan.operation.windowEndAtUtc) ||
    metrics.stabilitySeconds < data.plan.operation.stabilitySeconds ||
    data.measurements.clockUncertaintyMs >
      data.plan.operation.maximumClockUncertaintyMs ||
    metrics.rpoSeconds + metrics.uncertaintyBoundSeconds > 300 ||
    metrics.rtoSeconds + metrics.uncertaintyBoundSeconds > 14400
  )
    throw new Error("MEASUREMENT_TARGET_OR_WINDOW_NOT_MET");
  return { status: "COMPLETE_FOR_INDEPENDENT_REVIEW", ...metrics };
}

export function emptyPhase() {
  return {
    status: "NOT_RUN",
    startedAtUtc: null,
    endedAtUtc: null,
    operatorRef: null,
    reviewerRef: null,
    sourceRef: null,
    targetRef: null,
    command: null,
    exitCode: null,
    logs: [],
    providerEvidence: [],
    reviewRef: null,
    reviewedAtUtc: null,
  };
}
