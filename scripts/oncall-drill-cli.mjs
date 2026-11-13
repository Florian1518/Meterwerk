import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OnCallDrill, STATUS } from "./oncall-drill.mjs";
import { createLocalProvider } from "./oncall-local-provider.mjs";
import { createSyntheticReceiver } from "./synthetic-webhook-receiver.mjs";
import { networkGuardStats } from "./oncall-network-guard.mjs";

// No endpoint/env/credential/approval/live arguments are accepted by this CLI.
console.log("DRILL MODE: DRY_RUN");
const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== "--validate-local")) {
  console.error("UNSUPPORTED_ARGUMENT: only --validate-local is available");
  process.exitCode = 1;
} else if (args.length === 0) {
  console.log(
    "RESULT: NOT_EXECUTED; no receiver started, no notification dispatched",
  );
  console.log(STATUS.human);
  console.log(STATUS.operational);
} else {
  const drillId = `local-${randomUUID()}`;
  const correlationKey = `drill:${drillId}`;
  const directory = join(".local", "oncall-drill", drillId);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const server = createSyntheticReceiver({
    output: join(directory, "receiver.jsonl"),
  });
  let runner;
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    runner = new OnCallDrill(
      { drillId, correlationKey, localValidation: true },
      {
        provider: createLocalProvider(
          `http://127.0.0.1:${server.address().port}/alerts`,
        ),
        auditPath: join(directory, "audit.jsonl"),
      },
    );
    await runner.precheck();
    await runner.trigger();
    await runner.deliveryReceipt();
    const at = new Date().toISOString();
    await runner.humanAck({
      correlationKey,
      kind: "synthetic_human_ack",
      actorRef: "local-test-operator",
      evidenceRef: "local:synthetic-human-ack",
      receiptConfirmed: true,
      receiptAtUtc: at,
      acknowledgedAtUtc: at,
    });
    await runner.resolve(correlationKey);
    await runner.resolveReceipt();
    await runner.finalize();
    console.log("HUMAN ON-CALL DRILL RUNNER: LOCALLY VALIDATED");
  } catch {
    console.error("LOCAL_DRILL_FAILED; inspect redacted local evidence");
    process.exitCode = 1;
  } finally {
    if (runner)
      writeFileSync(
        join(directory, "evidence.json"),
        JSON.stringify(
          { ...runner.evidence, networkGuard: networkGuardStats() },
          null,
          2,
        ) + "\n",
        { flag: "wx", mode: 0o600 },
      );
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    console.log(`Local evidence: ${directory}`);
    console.log(JSON.stringify(networkGuardStats()));
    console.log(STATUS.human);
    console.log(STATUS.operational);
  }
}
