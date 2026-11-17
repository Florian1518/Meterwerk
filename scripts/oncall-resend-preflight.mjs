import { resendConfiguration } from "./oncall-resend-config.mjs";
// No transport import/construction, DNS, credential validation or HTTP request.
try {
  if (process.argv.length !== 2)
    throw new Error("PREFLIGHT_ARGUMENTS_FORBIDDEN");
  resendConfiguration(process.env);
  console.log(
    "RESEND CONFIGURATION: VALID; NO REQUEST; NO SEND; KEY VALIDITY AND LIVE APPROVAL NOT CHECKED",
  );
} catch {
  console.error(
    "RESEND PREFLIGHT FAILED: check configuration; NO REQUEST; NO SEND",
  );
  process.exitCode = 1;
}
