import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { z } from "zod";
import {
  planSchema,
  planSha256,
  phases,
  approvalNames,
  emptyPhase,
  preflightRecoveryPackage,
  calculateRecoveryMeasurements,
  validateCompletedRecoveryEvidence,
} from "../scripts/recovery-execution-package.mjs";
const templatePath =
  "docs/operations-acceptance/staging-recovery-run-state.json";
const now = new Date("2026-11-25T10:00:00.000Z");
const utc = (seconds) => new Date(now.getTime() + seconds * 1000).toISOString();
const artifact = () => ({ ref: "test-only:artifact", sha256: "a".repeat(64) });
// Synthetic in-memory inputs only. Never used as actual run state or approvals.
function fixture() {
  function fill(s, path = "") {
    if (s.const !== undefined) return s.const;
    if (s.enum) return s.enum[0];
    if (s.anyOf) return null;
    if (s.type === "object")
      return Object.fromEntries(
        Object.entries(s.properties).map(([k, v]) => [
          k,
          fill(v, path + "." + k),
        ]),
      );
    if (s.type === "array") return s.items.enum ? [...s.items.enum] : [];
    if (s.type === "number" || s.type === "integer") return s.minimum ?? 1;
    if (s.format === "date-time") return utc(-120);
    if (s.pattern?.includes("{64}"))
      return s.pattern.includes("@sha256")
        ? "test-only/image@sha256:" + "a".repeat(64)
        : "a".repeat(64);
    if (s.pattern?.includes("{40}")) return "b".repeat(40);
    if (path.endsWith("projectName")) return "meterwerk-recovery-test-only";
    if (path.endsWith("databaseName")) return "meterwerk_recovery_test_only";
    return "test-only:" + path.slice(1);
  }
  const plan = fill(z.toJSONSchema(planSchema));
  plan.source.mode = "full-backup";
  plan.source.walCoverageEvidence = null;
  for (const name of phases) plan.operation.commands[name] = artifact();
  plan.principal.sourceResourceRef = plan.source.resourceRef;
  plan.principal.targetResourceRef = plan.target.targetRef;
  plan.operation.windowStartAtUtc = utc(-60);
  plan.operation.windowEndAtUtc = utc(3600);
  plan.principal.startsAtUtc = utc(-120);
  plan.principal.expiresAtUtc = utc(7200);
  plan.operation.stabilitySeconds = 10;
  plan.operation.maximumClockUncertaintyMs = 1000;
  const record = {
    schemaVersion: 2,
    recordKind: "STAGING_RECOVERY_EXECUTION_PACKAGE",
    executionStatus: "NOT_EXECUTED",
    result: "BLOCKED",
    plan,
    approvals: {},
    phases: Object.fromEntries(phases.map((p) => [p, emptyPhase()])),
    measurements: null,
    cleanup: null,
  };
  for (const name of approvalNames)
    record.approvals[name] = {
      ref: "test-only:approval-" + name,
      approvedByRef:
        name === "change"
          ? plan.operation.changeOwnerRef
          : name === "reviewer"
            ? plan.operation.reviewerRef
            : "test-only:owner",
      approvedAtUtc: utc(-120),
      planSha256: planSha256(plan),
    };
  return record;
}
function bind(p) {
  for (const a of Object.values(p.approvals)) a.planSha256 = planSha256(p.plan);
  return p;
}
function measured() {
  return {
    incidentReferenceAtUtc: utc(0),
    restoredFrontierAtUtc: utc(-30),
    restoreStartedAtUtc: utc(30),
    restoreCompletedAtUtc: utc(50),
    applicationReadyAtUtc: utc(70),
    integrityCompletedAtUtc: utc(80),
    businessValidatedAtUtc: utc(80),
    stabilityStartedAtUtc: utc(80),
    businessRestoredAtUtc: utc(90),
    cleanupStartedAtUtc: utc(90),
    cleanupCompletedAtUtc: utc(100),
    clockUncertaintyMs: 100,
    lostAcknowledgedProbeCount: 2,
    referenceEvidence: artifact(),
    frontierEvidence: artifact(),
    acknowledgedProbeEvidence: artifact(),
    restorationEvidence: artifact(),
    clockEvidence: artifact(),
  };
}
function complete() {
  const p = fixture();
  p.executionStatus = "COMPLETED";
  p.result = "PASS";
  p.measurements = measured();
  p.cleanup = {
    resourceDisposition: artifact(),
    principalRevocation: artifact(),
    plaintextDisposal: artifact(),
    evidenceRetention: artifact(),
  };
  phases.forEach((name, i) => {
    p.phases[name] = {
      status: "PASS",
      startedAtUtc: utc(i * 10),
      endedAtUtc: utc((i + 1) * 10),
      operatorRef: p.plan.operation.operatorRef,
      reviewerRef: p.plan.operation.reviewerRef,
      sourceRef: p.plan.source.resourceRef,
      targetRef: p.plan.target.targetRef,
      command: p.plan.operation.commands[name],
      exitCode: 0,
      logs: [artifact()],
      providerEvidence: [artifact()],
      reviewRef: "test-only:review",
      reviewedAtUtc: utc(120),
    };
  });
  return p;
}

test("prepared real run has no invented IDs, approvals, measurements or execution", () => {
  const p = JSON.parse(readFileSync(templatePath));
  assert.equal(p.plan.runId, "staging-recovery-preparation-f2a89d1");
  assert.equal(p.plan.candidateSha, null);
  assert.equal(
    p.plan.planRevisionSha,
    "f2a89d188dde37cf434aee21585be0f8e43b7812",
  );
  for (const v of [
    p.plan.source.resourceRef,
    p.plan.target.targetRef,
    p.plan.principal.principalRef,
    p.plan.principal.contractUserId,
    p.approvals.change.ref,
    p.approvals.reviewer.ref,
  ])
    assert.equal(v, null);
  assert.equal(p.measurements, null);
  assert.ok(Object.values(p.phases).every((p) => p.status === "NOT_RUN"));
  const r = preflightRecoveryPackage(p, now);
  assert.equal(r.status, "BLOCKED");
  assert.ok(r.missing.some((x) => x.includes("contractUserId")));
  assert.ok(r.missing.some((x) => x.includes("windowEnd")));
});
test("prepared local procedure references bind to versioned artifacts by SHA-256", () => {
  const p = JSON.parse(readFileSync(templatePath));
  for (const [name, item] of Object.entries(p.plan.operation.procedures)) {
    const bytes = execFileSync("git", ["show", `HEAD:${item.ref}`]);
    assert.equal(
      createHash("sha256").update(bytes).digest("hex"),
      item.sha256,
      `${name} must hash the versioned local artifact`,
    );
  }
  for (const item of [
    p.plan.operation.rollbackProcedure,
    p.plan.operation.abortProcedure,
    p.plan.operation.cleanupProcedure,
    p.plan.operation.businessChecks,
    p.plan.operation.integrityQueries,
    p.plan.operation.measurementProcedure,
  ]) {
    const bytes = execFileSync("git", ["show", `HEAD:${item.ref}`]);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), item.sha256);
  }
});
test("prepared state keeps provider commands external and required", () => {
  const p = JSON.parse(readFileSync(templatePath));
  const r = preflightRecoveryPackage(p, now);
  assert.equal(r.status, "BLOCKED");
  for (const name of phases.filter((name) => name !== "PREFLIGHT"))
    assert.ok(
      r.missing.includes(
        `plan.operation.commands.${name}:EXTERNAL_EXECUTION_COMMAND_REQUIRED`,
      ),
    );
});
test("fully bound synthetic fixture is ready but never executes or mutates", () => {
  const p = fixture();
  const before = JSON.stringify(p);
  const r = preflightRecoveryPackage(p, now);
  assert.equal(r.status, "READY FOR REAL RECOVERY", JSON.stringify(r));
  assert.equal(r.executionStatus, "NOT_EXECUTED");
  assert.equal(JSON.stringify(p), before);
});
for (const path of [
  "plan.source.resourceRef",
  "plan.target.targetRef",
  "plan.principal.principalRef",
  "plan.principal.contractUserId",
  "approvals.change.ref",
  "approvals.cleanup.ref",
  "approvals.reviewer.ref",
  "plan.operation.reviewerRef",
  "plan.operation.windowStartAtUtc",
  "plan.operation.windowEndAtUtc",
]) {
  test("missing gate fails closed: " + path, () => {
    const p = fixture();
    const parts = path.split(".");
    const key = parts.pop();
    parts.reduce((o, k) => o[k], p)[key] = null;
    assert.equal(preflightRecoveryPackage(p, now).status, "BLOCKED");
  });
}
const negatives = {
  approvalAfterWindow: (p) => (p.approvals.change.approvedAtUtc = utc(1)),
  noActualReview: (p) =>
    (p.approvals.reviewer.approvedByRef = "test-only:other"),
  production: (p) => (p.plan.target.environment = "production"),
  sourceProduction: (p) => (p.plan.source.environment = "production"),
  nonIsolated: (p) => (p.plan.target.isolated = false),
  nonEmpty: (p) => (p.plan.target.emptyDatabaseConfirmed = false),
  activeStaging: (p) =>
    (p.plan.target.targetRef = p.plan.target.activeStagingTargetRef),
  sourceOverwrite: (p) => (p.plan.target.targetRef = p.plan.source.resourceRef),
  permanentAdmin: (p) => (p.plan.principal.admin = true),
  productionAccess: (p) => (p.plan.principal.productionAccess = true),
  defaultCredentials: (p) => (p.plan.principal.defaultCredentials = true),
  noAudit: (p) => (p.plan.principal.auditEnabled = false),
  wildcardRights: (p) => (p.plan.principal.permissions[0] = "*"),
  duplicateRights: (p) =>
    p.plan.principal.permissions.fill("source:read-version"),
  foreignPrincipal: (p) =>
    (p.plan.principal.targetResourceRef = "test-only:foreign"),
  futureWindow: (p) => (p.plan.operation.windowStartAtUtc = utc(1)),
  expiredWindow: (p) => (p.plan.operation.windowEndAtUtc = utc(0)),
  expiresDuringWindow: (p) => (p.plan.principal.expiresAtUtc = utc(5)),
  selfReview: (p) =>
    (p.plan.operation.reviewerRef = p.plan.operation.operatorRef),
  placeholder: (p) => (p.plan.source.resourceRef = "BLOCKED:SOURCE_REQUIRED"),
  pendingCommands: (p) => (p.plan.operation.commands.CLEANUP = null),
  noCleanup: (p) => (p.plan.operation.cleanupProcedure = null),
  pitrWithoutWal: (p) => (p.plan.source.mode = "pitr"),
  futureVerification: (p) => (p.plan.source.verifiedAtUtc = utc(1)),
  mutableImage: (p) => (p.plan.target.images.db = "postgres:latest"),
  unknownFields: (p) => (p.plan.target.ignoredUnsafeField = true),
  urlSecret: (p) =>
    (p.plan.source.resourceRef =
      "postgresql://test-user:test-password@test.invalid/test-db"),
  started: (p) => (p.executionStatus = "RUNNING"),
  aborted: (p) => (p.executionStatus = "ABORTED"),
  alreadyCompleted: (p) => (p.executionStatus = "COMPLETED"),
  fabricatedPhase: (p) => (p.phases.PREFLIGHT.status = "PASS"),
  fabricatedMetrics: (p) => (p.measurements = measured()),
};
for (const [name, mutate] of Object.entries(negatives))
  test("fail closed: " + name, () => {
    const p = fixture();
    mutate(p);
    bind(p);
    assert.equal(preflightRecoveryPackage(p, now).status, "BLOCKED");
  });
test("resource or command change invalidates all existing approvals", () => {
  const p = fixture();
  p.plan.operation.commands.RESTORE_START.sha256 = "c".repeat(64);
  assert.ok(
    preflightRecoveryPackage(p, now).missing.includes(
      "APPROVAL_CHANGE_PLAN_BINDING_MISMATCH",
    ),
  );
});
test("secret rejection never echoes values", () => {
  const p = fixture();
  p.plan.password = "sensitive-test-marker";
  const r = preflightRecoveryPackage(p, now);
  assert.equal(r.status, "BLOCKED");
  assert.ok(!JSON.stringify(r).includes("sensitive-test-marker"));
});
test("RPO/RTO use real-input timestamps, include operator time, separate restore/cleanup and never award acceptance", () => {
  const r = calculateRecoveryMeasurements(measured());
  assert.equal(r.rpoSeconds, 30);
  assert.equal(r.rtoSeconds, 90);
  assert.equal(r.restoreDurationSeconds, 20);
  assert.equal(r.preRestoreSeconds, 30);
  assert.equal(r.cleanupSeconds, 10);
  assert.equal(r.uncertaintyBoundSeconds, 0.2);
  assert.equal(r.acceptance, "NOT_ASSESSED");
});
for (const key of [
  "restoredFrontierAtUtc",
  "incidentReferenceAtUtc",
  "frontierEvidence",
  "clockEvidence",
  "lostAcknowledgedProbeCount",
])
  test("missing measurement fails: " + key, () => {
    const m = measured();
    delete m[key];
    assert.throws(() => calculateRecoveryMeasurements(m));
  });
test("reversed, future frontier, invalid calendar and non-UTC timestamps fail", () => {
  for (const [key, value] of [
    ["restoreCompletedAtUtc", utc(1)],
    ["restoredFrontierAtUtc", utc(1)],
    ["incidentReferenceAtUtc", "2026-02-30T10:00:00.000Z"],
    ["incidentReferenceAtUtc", "2026-11-25T11:00:00.000+01:00"],
  ]) {
    const m = measured();
    m[key] = value;
    assert.throws(() => calculateRecoveryMeasurements(m));
  }
});
test("complete evidence only yields independent review, not acceptance", () => {
  assert.equal(
    validateCompletedRecoveryEvidence(complete(), new Date(utc(300))).status,
    "COMPLETE_FOR_INDEPENDENT_REVIEW",
  );
});
for (const [name, mutate] of Object.entries({
  missingRevocation: (p) => (p.cleanup.principalRevocation = null),
  missingDisposition: (p) => (p.cleanup = null),
  cleanup: (p) => (p.phases.CLEANUP = emptyPhase()),
  failed: (p) => (p.phases.INTEGRITY_VALIDATION.status = "FAIL"),
  logs: (p) => (p.phases.RESTORE_COMPLETION.logs = []),
  review: (p) => (p.phases.BUSINESS_VALIDATION.reviewRef = null),
  foreignTarget: (p) => (p.phases.CLEANUP.targetRef = "test-only:foreign"),
  binding: (p) => (p.measurements.restoreStartedAtUtc = utc(31)),
  overRpo: (p) => (p.measurements.restoredFrontierAtUtc = utc(-301)),
  uncertainty: (p) => (p.measurements.clockUncertaintyMs = 1001),
  shortStability: (p) => (p.measurements.stabilityStartedAtUtc = utc(89)),
  provider: (p) => (p.phases.SOURCE_VALIDATION.providerEvidence = []),
})) {
  test("evidence fails closed: " + name, () => {
    const p = complete();
    mutate(p);
    assert.throws(() =>
      validateCompletedRecoveryEvidence(p, new Date(utc(300))),
    );
  });
}
test("CLI integration is read-only, blocked with explicit missing inputs, rejects execute", () => {
  const bytes = readFileSync(templatePath);
  for (const args of [
    ["--validate-only", templatePath],
    ["--execute", templatePath],
    ["--validate-only", "missing-test-only.json"],
  ]) {
    const r = spawnSync(
      process.execPath,
      [
        "--import",
        "./scripts/oncall-network-guard.mjs",
        "scripts/staging-recovery-preflight.mjs",
        ...args,
      ],
      { encoding: "utf8" },
    );
    assert.equal(r.status, 2, r.stderr);
    assert.equal(JSON.parse(r.stdout).status, "BLOCKED");
  }
  assert.deepEqual(readFileSync(templatePath), bytes);
});

test("fractional milliseconds are preserved and RTO upper bound is not rounded down", () => {
  const m = measured();
  m.restoredFrontierAtUtc = "2026-11-25T09:59:29.999Z";
  assert.equal(calculateRecoveryMeasurements(m).rpoSeconds, 30.001);
});

test("future completed evidence is rejected", () => {
  assert.throws(() => validateCompletedRecoveryEvidence(complete(), now));
});
test("RTO target includes all time after incident, not just restore", () => {
  const p = complete();
  p.plan.operation.windowEndAtUtc = utc(20000);
  p.plan.principal.expiresAtUtc = utc(21000);
  bind(p);
  p.measurements.businessRestoredAtUtc = utc(14401);
  p.measurements.cleanupStartedAtUtc = utc(14401);
  p.measurements.cleanupCompletedAtUtc = utc(14402);
  p.phases.BUSINESS_VALIDATION.endedAtUtc = utc(14401);
  p.phases.CLEANUP.startedAtUtc = utc(14401);
  p.phases.CLEANUP.endedAtUtc = utc(14402);
  for (const phase of Object.values(p.phases)) phase.reviewedAtUtc = utc(15000);
  assert.equal(
    calculateRecoveryMeasurements(p.measurements).restoreDurationSeconds,
    20,
  );
  assert.throws(
    () => validateCompletedRecoveryEvidence(p, new Date(utc(16000))),
    /TARGET_OR_WINDOW/,
  );
});
