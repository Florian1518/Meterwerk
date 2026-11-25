import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Offline document checks only: no environment, subprocess or network access.
const read = (path) => readFileSync(path, "utf8").replace(/^\uFEFF/, "");
const json = (path) => JSON.parse(read(path));
const base = "docs/operations-acceptance/";
const assessment = read(`${base}ASSESSMENT.md`);
assert.ok(assessment.includes("HUMAN ON-CALL DRILL RUNNER: LOCALLY VALIDATED"));
assert.ok(
  assessment.includes("HUMAN ON-CALL DRILL RUNNER RESUME: LOCALLY VALIDATED"),
);
const scripts = json("package.json").scripts;
assert.equal(scripts["drill:oncall"], "node scripts/oncall-drill-cli.mjs");
assert.equal(
  scripts["drill:oncall:validate"],
  "node --import ./scripts/oncall-network-guard.mjs --test tests/oncall-drill.test.mjs tests/oncall-drill-resume.test.mjs && node --import ./scripts/oncall-network-guard.mjs scripts/oncall-drill-cli.mjs --validate-local",
);
assert.equal(
  scripts["drill:oncall:status"],
  "node scripts/oncall-drill-cli.mjs status",
);
assert.equal(
  scripts["drill:oncall:resume"],
  "node --import ./scripts/oncall-network-guard.mjs scripts/oncall-drill-cli.mjs resume",
);
for (const [item, status] of [
  ["PHASE 3 TECHNICAL ACCEPTANCE", "CLOSED"],
  ["PHASE 3 OPERATIONAL PREPARATION", "READY"],
  ["PHASE 3 OPERATIONAL ACCEPTANCE", "PENDING EXTERNAL VALIDATION"],
  ["CORE ALERTING OPERATIONAL ACCEPTANCE", "PASSED"],
  ["OPTIONAL PAGERDUTY PROVIDER VALIDATION", "NOT PERFORMED"],
  ["STAGING RECOVERY PREPARATION", "READY"],
  [
    "STAGING RECOVERY EXECUTION",
    "BLOCKED – awaiting approved source/principal",
  ],
  ["IAM LEAST PRIVILEGE", "BLOCKED – awaiting real IONOS ContractUserId"],
  ["Operational RPO/RTO", "NOT YET VALIDATED BY REAL RECOVERY EXECUTION"],
  ["Human external notification / on-call response", "PASSED"],
]) {
  const row = assessment.split(/\r?\n/).find((line) =>
    line
      .split("|")
      .map((cell) => cell.trim())
      .includes(item),
  );
  assert.ok(row, `Missing status row: ${item}`);
  assert.equal(row.split("|")[2].trim(), status, item);
}
const index = read(`${base}EVIDENCE-INDEX.md`);
assert.ok(
  index.includes("HUMAN ON-CALL DRILL RUNNER RESUME | LOCALLY VALIDATED"),
);
for (const category of [
  "automated local test",
  "synthetic test",
  "offline validation",
  "operator preparation",
  "real external validation",
  "human operational validation",
])
  assert.ok(index.includes(category), `Missing evidence category: ${category}`);
for (const heading of [
  "Control / Acceptance Item",
  "Status",
  "Evidence Type",
  "Evidence Location",
  "Validated Locally?",
  "Validated Externally?",
  "Remaining Requirement",
])
  assert.ok(index.includes(heading), `Missing index column: ${heading}`);

const human = json(`${base}evidence-template.json`);
const staging = json(`${base}staging-recovery-evidence-template.json`);
for (const template of [human, staging]) {
  assert.equal(template.executionStatus, "NOT_EXECUTED");
  assert.equal(template.result, "BLOCKED");
}
assert.equal(human.recordKind, "TEMPLATE");
assert.deepEqual(human.approvals, []);
for (const value of Object.values(human.timestamps)) assert.equal(value, null);
for (const value of Object.values(human.metricsMs)) assert.equal(value, null);
for (const value of Object.values(staging.timeline)) assert.equal(value, null);
for (const key of ["rpoSeconds", "rtoSeconds", "restoreDurationSeconds"])
  assert.equal(staging.measurements[key], null);
assert.equal(human.externalReceipt.verified, null);
assert.equal(human.humanResponse.actorRef, null);
assert.equal(human.approvedTargetsMs.operationalRpo, 300000);
assert.equal(human.approvedTargetsMs.operationalRto, 14400000);
assert.equal(staging.measurements.operationalRpoTestTargetSeconds, 300);
assert.equal(staging.measurements.operationalRtoTestTargetSeconds, 14400);
assert.equal(staging.measurements.targetsAreContractual, false);

// This validates only the committed blank preparation template, never a live run.
const supplement = json(`${base}human-on-call-evidence-template.json`);
assert.equal(supplement.schemaVersion, 1);
assert.equal(supplement.recordKind, "HUMAN_ON_CALL_SUPPLEMENT_TEMPLATE");
assert.equal(supplement.evidenceType, "operator preparation");
assert.equal(supplement.executionStatus, "NOT_EXECUTED");
assert.equal(supplement.result, "BLOCKED");
for (const key of [
  "runId",
  "incidentKey",
  "correlationId",
  "baseEvidenceRef",
  "planRevisionSha",
  "candidateSha",
])
  assert.equal(supplement[key], null);
for (const group of [
  "binding",
  "approvedTargetsMs",
  "goDecision",
  "metricsMs",
  "cleanup",
  "review",
])
  for (const value of Object.values(supplement[group]))
    assert.equal(value, null);
for (const key of [
  "dispatchEvents",
  "receiptEvents",
  "humanEvents",
  "escalationEvents",
  "timingEvidence",
  "gateResults",
  "findings",
])
  assert.deepEqual(supplement[key], []);
for (const [key, value] of Object.entries(supplement.resolve)) {
  if (key === "result") assert.equal(value, "PENDING");
  else if (key === "lateOrDuplicateMessageRefs") assert.deepEqual(value, []);
  else assert.equal(value, null);
}
const drill = read(`${base}HUMAN-ON-CALL-EXECUTION.md`);
for (const text of [
  "DRILL MODE: DRY_RUN",
  "synthetic_human_ack",
  "LIVE_PROVIDER_NOT_IMPLEMENTED",
  "RESOLVE_RECEIPT",
  "EVIDENCE_FINALIZATION",
])
  assert.ok(drill.includes(text), `Missing runner boundary: ${text}`);
assert.ok(
  read(`${base}HUMAN-ON-CALL-EVIDENCE.md`).includes(
    "HUMAN_ON_CALL_LOCAL_VALIDATION",
  ),
);
for (const text of [
  "PENDING REAL HUMAN DRILL",
  "TEST / DRILL",
  "KEINE PRODUCTION-STÖRUNG",
  "critical/high",
  "info/normal",
  "TIMEOUT_UNKNOWN",
])
  assert.ok(drill.includes(text), `Missing drill boundary: ${text}`);

const archive = "docs/acceptance/phase3-final/";
const inventory = json(`${archive}SOURCE-INVENTORY.json`);
for (const entry of inventory.files) {
  const bytes = readFileSync(resolve(archive, entry.snapshot));
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    entry.sha256,
    entry.snapshot,
  );
}
const technical = read("docs/acceptance/PHASE-3-FINAL-ACCEPTANCE.md");
assert.ok(technical.includes("PHASE 3 TECHNICAL ACCEPTANCE: CLOSED"));
assert.ok(!technical.includes("Formaler Abschluss: nach normalem Review"));
assert.ok(!technical.includes("Der formale Abschluss erfolgt mit Review"));
assert.ok(
  !read(`${base}EVIDENCE-SCHEMA.md`).includes("Vorlage ausschließlich null"),
);

const run4 = read(base + "RUN-4-ACCEPTANCE.md");
for (const expected of [
  "resend-20261124-ca1c9e93-ca20-471b-ab15-8712be6560d0",
  "drill:debfd782-8fc7-4777-8ecf-d043c79e11b1",
  "COMPLETED",
  "FINALIZED",
  "WINDOW_EXPIRED_INCOMPLETE",
  "TIMEOUT_UNKNOWN",
  "ABORTED / FAIL",
  "ONCALL_EMAIL_SEND=false",
])
  assert.ok(run4.includes(expected), expected);
assert.ok(assessment.includes("Hardware Validation"));
assert.ok(index.includes("[Run 4"));

console.log(
  `Phase-3 document consistency passed; ${inventory.files.length} historical snapshot hashes preserved; templates remain unexecuted.`,
);
