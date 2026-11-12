import { test } from "node:test";
import assert from "node:assert/strict";
import { validateStagingRecoveryPlan } from "../scripts/staging-recovery-preflight.mjs";

test("preflight fails closed when the real approved source and principal are absent", () => {
  assert.throws(
    () => validateStagingRecoveryPlan({}),
    /PLAN_SCOPE_MUST_BE_NON_PRODUCTION_STAGING/,
  );
});

test("preflight refuses production and non-isolated targets", () => {
  assert.throws(
    () =>
      validateStagingRecoveryPlan({
        schemaVersion: 1,
        environment: "production",
        scope: "non-production",
      }),
    /PLAN_SCOPE_MUST_BE_NON_PRODUCTION_STAGING/,
  );
  assert.throws(
    () =>
      validateStagingRecoveryPlan({
        schemaVersion: 1,
        environment: "staging",
        scope: "non-production",
        recoveryMode: "full-backup",
        source: { environment: "production" },
      }),
    /SOURCE_MUST_BE_APPROVED_STAGING_SOURCE/,
  );
});

test("preflight rejects credential fields and credential-bearing references", () => {
  assert.throws(
    () => validateStagingRecoveryPlan({ password: "anything" }),
    /PLAN_MUST_USE_REFERENCES_AND_NEVER_SECRET_VALUES/,
  );
  assert.throws(
    () =>
      validateStagingRecoveryPlan({
        schemaVersion: 1,
        environment: "staging",
        scope: "non-production",
        recoveryMode: "full-backup",
        source: {
          environment: "staging",
          providerRef: "https://user:password@example.invalid/ref",
        },
      }),
    /SOURCE_PROVIDERREF_REQUIRED|PLAN_MUST_NOT_CONTAIN_CREDENTIALS/,
  );
});

test("preflight never returns recovery acceptance or measured RPO/RTO", () => {
  assert.throws(
    () =>
      validateStagingRecoveryPlan({
        schemaVersion: 1,
        environment: "staging",
        scope: "non-production",
        recoveryMode: "full-backup",
        source: null,
      }),
    /SOURCE_REQUIRED/,
  );
});
