import { diagnoseSmtp } from "./oncall-smtp-diagnose.mjs";
const result =
  process.argv.length === 2
    ? await diagnoseSmtp()
    : {
        ok: false,
        errorClass: "CONFIG",
        attempts: [],
        message: "NO EMAIL SENT",
      };
console.log(JSON.stringify(result, null, 2));
if (!result.ok) process.exitCode = 1;
