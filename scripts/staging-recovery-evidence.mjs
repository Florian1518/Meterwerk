import { readFile } from "node:fs/promises";
import { validateCompletedRecoveryEvidence } from "./recovery-execution-package.mjs";
try {
  if (process.argv.length !== 3) throw new Error("FILE_REQUIRED");
  const input = JSON.parse(await readFile(process.argv[2], "utf8"));
  console.log(
    JSON.stringify(validateCompletedRecoveryEvidence(input), null, 2),
  );
} catch {
  console.log(
    JSON.stringify({
      status: "BLOCKED",
      reason: "INCOMPLETE_INVALID_OR_FAILED_EVIDENCE",
      acceptance: "NOT_ASSESSED",
    }),
  );
  process.exitCode = 2;
}
