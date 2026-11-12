import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import {
  appendPagerDutyProbeAudit,
  dispatchPagerDutyTrigger,
} from "./pagerduty-events-v2.mjs";

const auditPath = "artifacts/pagerduty-provider-probe/audit.jsonl";

export function createProviderProbeEnvelope({ runId, now = () => new Date() }) {
  if (!/^\d{1,20}$/.test(runId ?? "")) {
    const error = new Error("PAGERDUTY_PROBE_RUN_ID_INVALID");
    error.code = "PAGERDUTY_PROBE_RUN_ID_INVALID";
    throw error;
  }
  const incidentAtUtc = now().toISOString();
  if (
    typeof incidentAtUtc !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(incidentAtUtc)
  ) {
    const error = new Error("PAGERDUTY_INVALID_CLOCK");
    error.code = "PAGERDUTY_INVALID_CLOCK";
    throw error;
  }
  return {
    incidentId: `pd-probe:${runId}`,
    correlationId: `pd-probe:${runId}`,
    environment: "non-production-drill",
    classification: "STALE_PIPELINE",
    incidentAtUtc,
    detectedAtUtc: incidentAtUtc,
    diagnosticContext: {
      lastHeartbeatAtUtc: incidentAtUtc,
      observedAgeMs: 0,
      thresholdMs: 900_000,
      sourceId: "pagerduty-provider-probe",
      runbookId: "PAGERDUTY-NON-PRODUCTION-PROBE",
    },
  };
}

export async function runProviderProbe({
  env = process.env,
  now = () => new Date(),
  fetchImpl = fetch,
  auditFile = auditPath,
}) {
  if (env.MANUAL_NON_PRODUCTION_CONFIRMATION !== "true") {
    const error = new Error("PAGERDUTY_PROBE_NOT_CONFIRMED");
    error.code = "PAGERDUTY_PROBE_NOT_CONFIRMED";
    throw error;
  }
  const runId = env.GITHUB_RUN_ID;
  const envelope = createProviderProbeEnvelope({ runId, now });
  mkdirSync(dirname(auditFile), { recursive: true, mode: 0o700 });
  appendPagerDutyProbeAudit(auditFile, {
    type: "PAGERDUTY_PROVIDER_PROBE_STARTED",
    runId,
    incidentId: envelope.incidentId,
    atUtc: envelope.incidentAtUtc,
  });
  let result;
  try {
    result = await dispatchPagerDutyTrigger({
      envelope,
      routingKey: env.PAGERDUTY_ROUTING_KEY,
      auditPath: auditFile,
      fetchImpl,
      now: () => now().toISOString(),
    });
  } catch (error) {
    if (
      ["PAGERDUTY_CREDENTIAL_MISSING", "PAGERDUTY_CREDENTIAL_INVALID"].includes(
        error?.code,
      )
    ) {
      appendPagerDutyProbeAudit(auditFile, {
        type: "PAGERDUTY_PROVIDER_PROBE_FAILED",
        runId,
        incidentId: envelope.incidentId,
        atUtc: now().toISOString(),
        reasonCode: error.code,
      });
    }
    throw error;
  }
  const safeResult = {
    type: "PAGERDUTY_PROVIDER_PROBE_RESULT",
    incidentId: envelope.incidentId,
    correlationId: envelope.correlationId,
    classification: envelope.classification,
    environment: envelope.environment,
    probeOnly: true,
    ...result,
  };
  return safeResult;
}

async function main() {
  try {
    const result = await runProviderProbe();
    // This says only that PagerDuty accepted the event; no operator delivery
    // or receipt is inferred from Events API v2's 202 response.
    console.log(
      JSON.stringify({
        outcome: result.outcome,
        providerAccepted: result.providerAccepted,
        deliveryConfirmed: result.deliveryConfirmed,
        incidentId: result.incidentId,
        providerResponseReceivedAtUtc: result.providerResponseReceivedAtUtc,
      }),
    );
  } catch (error) {
    const code =
      typeof error?.code === "string" ? error.code : "PAGERDUTY_PROBE_FAILED";
    console.error(code);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
