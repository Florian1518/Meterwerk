import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const placeholder =
  /^(?:TBD|TODO|CHANGEME|PLACEHOLDER|EXAMPLE|FIXTURE|REDACTED|UNKNOWN|NONE|NULL)$/i;
const forbiddenKey =
  /password|secret|token|credential|private.?key|database.?url|access.?key/i;
const refPattern = /^[^\s\r\n]{2,256}$/;

function fail(code) {
  throw new Error(code);
}

function record(value, code) {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(code);
  return value;
}

function reference(value, code) {
  if (
    typeof value !== "string" ||
    !refPattern.test(value) ||
    placeholder.test(value)
  )
    fail(code);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    try {
      if (new URL(value).username || new URL(value).password)
        fail("PLAN_MUST_NOT_CONTAIN_CREDENTIALS");
    } catch (error) {
      if (error.message === "PLAN_MUST_NOT_CONTAIN_CREDENTIALS") throw error;
      fail(code);
    }
  }
  return value;
}

function utc(value, code) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value) ||
    Number.isNaN(Date.parse(value))
  )
    fail(code);
}

function rejectSecrets(value) {
  if (Array.isArray(value)) return value.forEach(rejectSecrets);
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (forbiddenKey.test(key))
      fail("PLAN_MUST_USE_REFERENCES_AND_NEVER_SECRET_VALUES");
    rejectSecrets(child);
  }
}

/** Validate-only. Does not contact providers, read env vars, or mutate resources. */
export function validateStagingRecoveryPlan(plan) {
  record(plan, "PLAN_OBJECT_REQUIRED");
  rejectSecrets(plan);
  if (
    plan.schemaVersion !== 1 ||
    plan.environment !== "staging" ||
    plan.scope !== "non-production"
  )
    fail("PLAN_SCOPE_MUST_BE_NON_PRODUCTION_STAGING");
  if (!["full-backup", "pitr"].includes(plan.recoveryMode))
    fail("RECOVERY_MODE_INVALID");

  const source = record(plan.source, "SOURCE_REQUIRED");
  if (source.environment !== "staging")
    fail("SOURCE_MUST_BE_APPROVED_STAGING_SOURCE");
  for (const key of [
    "providerRef",
    "accountRef",
    "regionRef",
    "resourceRef",
    "versionRef",
    "manifestRef",
    "encryptionKeyRef",
    "approvedByRef",
  ])
    reference(source[key], `SOURCE_${key.toUpperCase()}_REQUIRED`);
  utc(source.backupAtUtc, "SOURCE_BACKUP_TIME_INVALID");
  utc(source.verifiedAtUtc, "SOURCE_VERIFICATION_TIME_INVALID");
  utc(source.recoveryPointAtUtc, "SOURCE_RECOVERY_POINT_INVALID");
  if (
    !/^[a-f0-9]{64}$/i.test(source.sha256 ?? "") ||
    !Number.isSafeInteger(source.sizeBytes) ||
    source.sizeBytes <= 0
  )
    fail("SOURCE_INTEGRITY_METADATA_INVALID");
  if (source.encrypted !== true || source.integrityVerified !== true)
    fail("SOURCE_MUST_BE_ENCRYPTED_AND_VERIFIED");
  if (plan.recoveryMode === "pitr" && source.walCoverageVerified !== true)
    fail("PITR_WAL_COVERAGE_NOT_VERIFIED");

  const principal = record(plan.principal, "PRINCIPAL_REQUIRED");
  for (const key of ["principalRef", "authorizationRef", "approvedByRef"])
    reference(principal[key], `PRINCIPAL_${key.toUpperCase()}_REQUIRED`);
  utc(principal.expiresAtUtc, "PRINCIPAL_EXPIRY_INVALID");
  if (Date.parse(principal.expiresAtUtc) <= Date.now())
    fail("PRINCIPAL_AUTHORIZATION_EXPIRED");
  for (const key of ["sourcePermissions", "targetPermissions"]) {
    if (
      !Array.isArray(principal[key]) ||
      principal[key].length === 0 ||
      principal[key].some(
        (item) =>
          typeof item !== "string" || !item.trim() || placeholder.test(item),
      )
    )
      fail(`PRINCIPAL_${key.toUpperCase()}_REQUIRED`);
  }

  const target = record(plan.target, "TARGET_REQUIRED");
  for (const key of [
    "targetRef",
    "accountRef",
    "regionRef",
    "databaseHostRef",
    "databaseName",
    "attachmentTargetRef",
    "webImageDigest",
    "workerImageDigest",
    "migrationImageDigest",
    "approvedByRef",
  ])
    reference(target[key], `TARGET_${key.toUpperCase()}_REQUIRED`);
  if (
    target.environment !== "staging" ||
    target.isolated !== true ||
    target.emptyDatabaseConfirmed !== true
  )
    fail("TARGET_MUST_BE_EMPTY_ISOLATED_STAGING");
  for (const key of [
    "webImageDigest",
    "workerImageDigest",
    "migrationImageDigest",
  ])
    if (!/@sha256:[a-f0-9]{64}$/i.test(target[key]))
      fail("TARGET_IMAGE_DIGEST_REQUIRED");

  const approval = record(plan.approval, "APPROVAL_REQUIRED");
  for (const key of ["changeRef", "approvedByRef", "rollbackPlanRef"])
    reference(approval[key], `APPROVAL_${key.toUpperCase()}_REQUIRED`);
  utc(approval.approvedAtUtc, "APPROVAL_TIME_INVALID");
  if (
    approval.sourceApproved !== true ||
    approval.targetApproved !== true ||
    approval.principalApproved !== true ||
    approval.cleanupApproved !== true
  )
    fail("EXPLICIT_SOURCE_TARGET_PRINCIPAL_AND_CLEANUP_APPROVAL_REQUIRED");

  return {
    status: "READY_FOR_OPERATOR_REVIEW",
    executionStatus: "NOT_EXECUTED",
    result: "NOT_ASSESSED",
  };
}

async function main(args) {
  if (args.length !== 2 || args[0] !== "--validate-only")
    fail(
      "USAGE: node scripts/staging-recovery-preflight.mjs --validate-only <approved-plan.json>",
    );
  let plan;
  try {
    plan = JSON.parse(await readFile(args[1], "utf8"));
  } catch {
    fail("PLAN_FILE_UNREADABLE_OR_INVALID_JSON");
  }
  const result = validateStagingRecoveryPlan(plan);
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
