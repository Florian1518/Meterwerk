import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { preflightRecoveryPackage } from "./recovery-execution-package.mjs";
export { preflightRecoveryPackage as validateStagingRecoveryPlan } from "./recovery-execution-package.mjs";
async function main(args) {
  if (args.length !== 2 || args[0] !== "--validate-only")
    throw new Error("USAGE_VALIDATE_ONLY_PACKAGE_JSON");
  let input;
  try {
    input = JSON.parse(await readFile(args[1], "utf8"));
  } catch {
    throw new Error("PACKAGE_UNREADABLE_OR_INVALID_JSON");
  }
  const result = preflightRecoveryPackage(input);
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  process.exitCode = result.status === "BLOCKED" ? 2 : 0;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main(process.argv.slice(2)).catch((error) => {
    const code = [
      "USAGE_VALIDATE_ONLY_PACKAGE_JSON",
      "PACKAGE_UNREADABLE_OR_INVALID_JSON",
    ].includes(error.message)
      ? error.message
      : "PACKAGE_VALIDATION_FAILED";
    process.stdout.write(
      JSON.stringify({
        status: "BLOCKED",
        executionStatus: "NOT_EXECUTED",
        missing: [code],
      }) + "\n",
    );
    process.exitCode = 2;
  });
}
