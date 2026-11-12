import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Offline document checks only: no environment, subprocess or network access.
const read = (path) => readFileSync(path, "utf8").replace(/^\uFEFF/, "");
const json = (path) => JSON.parse(read(path));
const base = "docs/operations-acceptance/";
const assessment = read(`${base}ASSESSMENT.md`);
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
  [
    "Human external notification / on-call response",
    "PENDING REAL HUMAN DRILL",
  ],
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
console.log(
  `Phase-3 document consistency passed; ${inventory.files.length} historical snapshot hashes preserved; templates remain unexecuted.`,
);
