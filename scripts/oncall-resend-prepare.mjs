import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { RunStore } from "./oncall-run-store.mjs";
import { OnCallDrill } from "./oncall-drill.mjs";
import { createResendEmailProvider } from "./oncall-resend-provider.mjs";
import { resendBinding } from "./oncall-resend-config.mjs";
import { RESEND_PREPARED_DRILL as plan } from "./oncall-resend-prepared-drill.mjs";

// No credentials, no send capability, no approval or window synthesis.
export function prepareResendRun({
  root = resolve(".local/oncall-drill"),
  env = process.env,
} = {}) {
  if (env.ONCALL_EMAIL_SEND !== "false")
    throw new Error("PREPARATION_REQUIRES_SEND_FALSE");
  const store = new RunStore(root, plan.drill_id, { create: true });
  try {
    new OnCallDrill(
      {
        drillId: plan.drill_id,
        correlationKey: plan.correlation_key,
        mode: "LIVE_DRILL",
        environment: "drill",
        ackDeadlineMs: plan.ack_deadline_ms,
        liveApproval: {
          send_approved: false,
          reference: plan.approval_reference,
          provider_confirmed: true,
          provider_binding: resendBinding(plan),
          from: plan.from,
          primary: plan.primary,
          backup: plan.backup,
          window_confirmed: false,
          window_start: null,
          window_end: null,
        },
      },
      {
        provider: createResendEmailProvider({
          store,
          env: { ONCALL_EMAIL_SEND: "false" },
          request: () => {
            throw new Error("PREPARATION_CANNOT_SEND");
          },
        }),
        persistence: store,
        auditPath: store.auditPath,
      },
    );
    return store.load().state;
  } finally {
    store.close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const state = prepareResendRun();
    console.log(
      JSON.stringify(
        {
          run_id: state.run_id,
          drill_id: state.drill_id,
          correlation_id: state.correlation_key,
          status: "PREPARED",
          final_result: state.evidence_status,
          window_confirmed: false,
          send_approved: false,
        },
        null,
        2,
      ),
    );
    console.log("NO EXTERNAL REQUEST\nNO EMAIL SENT");
  } catch {
    console.error("PREPARATION_FAILED; existing runs are never overwritten");
    process.exitCode = 1;
  }
}
