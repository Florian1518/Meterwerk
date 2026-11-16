import { verifySmtp } from "./oncall-smtp-verify.mjs";
const result =
  process.argv.length === 2
    ? await verifySmtp()
    : { ok: false, errorClass: "CONFIG" };
if (result.ok) {
  console.log("SMTP CONNECTIVITY/AUTH: VERIFIED; NO EMAIL SENT");
} else {
  console.error(
    `SMTP CONNECTIVITY/AUTH: FAILED (${result.errorClass}); NO EMAIL SENT`,
  );
  process.exitCode = 1;
}
