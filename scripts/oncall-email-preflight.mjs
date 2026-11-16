import { smtpConfiguration } from "./oncall-smtp-config.mjs";
// Configuration only: deliberately no provider/transport construction or DNS.
try {
  if (process.argv.length !== 2)
    throw new Error("PREFLIGHT_ARGUMENTS_FORBIDDEN");
  smtpConfiguration(process.env);
  console.log(
    "SMTP CONFIGURATION: VALID; NO CONNECTION; NO SEND; LIVE APPROVAL NOT CHECKED",
  );
} catch {
  console.error(
    "SMTP PREFLIGHT FAILED: check required environment fields; no connection or send attempted.",
  );
  process.exitCode = 1;
}
