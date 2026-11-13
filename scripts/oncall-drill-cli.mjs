import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { OnCallDrill, STATUS } from "./oncall-drill.mjs";
import { RunStore } from "./oncall-run-store.mjs";
import { createLocalProvider } from "./oncall-local-provider.mjs";
import { createSyntheticReceiver } from "./synthetic-webhook-receiver.mjs";
import { networkGuardStats } from "./oncall-network-guard.mjs";

const root = resolve(".local", "oncall-drill");
const args = process.argv.slice(2);
if (args[1] === "--") args.splice(1, 1);
const command = args[0];
const runId = args[1];
console.log("DRILL MODE: DRY_RUN");
const usage =
  "Commands: [--validate-local] | status <run-id> | resume <run-id> | cleanup <run-id> --discard-local[--finalized]";
const printStatuses = () => {
  console.log(STATUS.human);
  console.log(STATUS.operational);
};
const printError = (error) => {
  console.error(error?.message ?? "DRILL_FAILED");
  process.exitCode = 1;
};

async function execute(runner, key) {
  if (runner.phase === "PRECHECK") await runner.precheck();
  if (runner.phase === "TRIGGER") await runner.trigger();
  if (runner.phase === "DELIVERY_RECEIPT") await runner.deliveryReceipt();
  if (runner.phase === "HUMAN_ACK") {
    const at = new Date().toISOString();
    await runner.humanAck({
      correlationKey: key,
      kind: "synthetic_human_ack",
      actorRef: "local-test-operator",
      evidenceRef: "local:synthetic-human-ack",
      receiptConfirmed: true,
      receiptAtUtc: at,
      acknowledgedAtUtc: at,
    });
  }
  if (runner.phase === "RESOLVE") await runner.resolve(key);
  if (runner.phase === "RESOLVE_RECEIPT") await runner.resolveReceipt();
  if (runner.phase === "EVIDENCE_FINALIZATION") await runner.finalize();
}

async function runLocal(id, isResume = false) {
  const dir = join(root, id);
  const store = isResume
    ? new RunStore(root, id)
    : new RunStore(root, id, { create: true });
  const loaded = isResume ? store.load() : null;
  const key = loaded?.state.correlation_key ?? `drill:${id}`;
  const receiver = createSyntheticReceiver({
    output: join(dir, "receiver.jsonl"),
    ledgerDirectory: join(dir, "receipts"),
  });
  let runner;
  try {
    await new Promise((resolveListen, reject) => {
      receiver.once("error", reject);
      receiver.listen(0, "127.0.0.1", resolveListen);
    });
    const provider = createLocalProvider(
      `http://127.0.0.1:${receiver.address().port}/alerts`,
    );
    if (isResume)
      runner = await OnCallDrill.resume(
        { drillId: id, correlationKey: key },
        { provider, persistence: store },
      );
    else {
      runner = new OnCallDrill(
        { drillId: id, correlationKey: key, localValidation: true },
        { provider, auditPath: store.auditPath, persistence: store },
      );
    }
    await execute(runner, key);
    console.log("HUMAN ON-CALL DRILL RUNNER RESUME: LOCALLY VALIDATED");
  } finally {
    if (runner)
      writeFileSync(
        join(dir, "evidence.json"),
        JSON.stringify(
          { ...runner.evidence, networkGuard: networkGuardStats() },
          null,
          2,
        ) + "\n",
        { mode: 0o600 },
      );
    receiver.closeAllConnections();
    await new Promise((done) => receiver.close(done));
    store.close();
    printStatuses();
  }
}

try {
  if (!command) {
    console.log(
      "RESULT: NOT_EXECUTED; no receiver started, no notification dispatched",
    );
    printStatuses();
  } else if (command === "--validate-local" && args.length === 1) {
    await runLocal(`local-${randomUUID()}`);
  } else if (command === "status" && args.length === 2) {
    const store = new RunStore(root, runId, { readOnly: true });
    const { state } = store.load();
    console.log(
      JSON.stringify(
        {
          run_id: state.run_id,
          mode: state.mode,
          provider: state.provider,
          environment: state.environment,
          correlation_key: state.correlation_key,
          current_phase: state.current_phase,
          completed_phases: state.completed_phases,
          phase_status: state.phase_status,
          evidence_status: state.evidence_status,
          terminal_status: state.terminal_status,
          resume_count: state.resume_count,
          state_version: state.state_version,
        },
        null,
        2,
      ),
    );
  } else if (command === "resume" && args.length === 2) {
    await runLocal(runId, true);
  } else if (
    command === "cleanup" &&
    (args.length === 3 || args.length === 4)
  ) {
    const flags = new Set(args.slice(2));
    if (
      !["--discard-local", "--discard-finalized-local"].every(
        (flag) => !flags.has(flag),
      ) ||
      [...flags].some(
        (flag) =>
          !["--discard-local", "--discard-finalized-local"].includes(flag),
      ) ||
      flags.size !== args.length - 2
    )
      throw new Error(usage);
    const store = new RunStore(root, runId);
    store.cleanup({
      discardLocal: flags.has("--discard-local"),
      discardFinalizedLocal: flags.has("--discard-finalized-local"),
    });
    console.log("LOCAL RUN STATE REMOVED");
  } else throw new Error(usage);
} catch (error) {
  printError(error);
}
