import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RunStore } from "../../scripts/oncall-run-store.mjs";
import { OnCallDrill } from "../../scripts/oncall-drill.mjs";
import { createResendEmailProvider } from "../../scripts/oncall-resend-provider.mjs";
import {
  resendBinding,
  resendConfiguration,
} from "../../scripts/oncall-resend-config.mjs";
import { RESEND_PLANNED_DRILL as plan } from "../../scripts/oncall-resend-planned-drill.mjs";

// Fresh synthetic state only. Never copy or mutate operational run evidence.
export function plannedFixture(t, env, selectedPlan = plan) {
  const plan = selectedPlan;
  const root = mkdtempSync(join(tmpdir(), "synthetic-operator-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = new RunStore(root, plan.drill_id, { create: true });
  try {
    new OnCallDrill(
      {
        drillId: plan.drill_id,
        correlationKey: plan.correlation_key,
        mode: "LIVE_DRILL",
        environment: "drill",
        liveApproval: {
          send_approved: true,
          reference: plan.approval_reference,
          provider_confirmed: true,
          provider_binding: resendBinding(resendConfiguration(env)),
          from: plan.from,
          primary: plan.primary,
          backup: plan.backup,
          window_confirmed: true,
          window_start: plan.window_start,
          window_end: plan.window_end,
        },
      },
      {
        provider: createResendEmailProvider({
          store,
          env,
          request: () => {
            throw new Error("FIXTURE_MUST_NOT_SEND");
          },
        }),
        persistence: store,
        auditPath: store.auditPath,
        now: () => plan.window_start,
      },
    );
  } finally {
    store.close();
  }
  return root;
}
