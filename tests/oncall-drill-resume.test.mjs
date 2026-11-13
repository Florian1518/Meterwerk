import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { RunStore } from "../scripts/oncall-run-store.mjs";
import { OnCallDrill, PHASES } from "../scripts/oncall-drill.mjs";
import { createLocalProvider } from "../scripts/oncall-local-provider.mjs";
import { createSyntheticReceiver } from "../scripts/synthetic-webhook-receiver.mjs";
import { atomicWrite, validateRunState } from "../scripts/oncall-run-store.mjs";

async function setup(t, id = "resume-test") {
  const base = mkdtempSync(join(tmpdir(), "meterwerk-resume-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  let store = new RunStore(base, id, { create: true });
  const dir = store.directory;
  const receiver = createSyntheticReceiver({
    output: join(dir, "receiver.jsonl"),
    ledgerDirectory: join(dir, "receipts"),
  });
  await new Promise((resolve) => receiver.listen(0, "127.0.0.1", resolve));
  const provider = createLocalProvider(
    `http://127.0.0.1:${receiver.address().port}/alerts`,
  );
  const correlationKey = `drill:${id}`;
  const auditPath = store.auditPath;
  const runner = new OnCallDrill(
    { drillId: id, correlationKey, localValidation: true },
    { provider, auditPath, persistence: store },
  );
  const resume = async (overrides = {}) => {
    store.close();
    store = new RunStore(base, id);
    return OnCallDrill.resume(
      { drillId: id, correlationKey, ...overrides },
      { provider, persistence: store },
    );
  };
  t.after(async () => {
    try {
      store.close();
    } catch {}
    receiver.closeAllConnections();
    if (receiver.listening)
      await new Promise((resolve) => receiver.close(resolve));
  });
  return {
    base,
    id,
    store: () => store,
    runner,
    resume,
    provider,
    receiver,
    dir,
    correlationKey,
    auditPath,
  };
}
const ack = (key) => {
  const at = new Date().toISOString();
  return {
    correlationKey: key,
    kind: "synthetic_human_ack",
    actorRef: "test-operator",
    evidenceRef: "local:test-ack",
    receiptConfirmed: true,
    receiptAtUtc: at,
    acknowledgedAtUtc: at,
  };
};

test("resumes after delivery receipt without a duplicate trigger and finalizes synthetic evidence", async (t) => {
  const f = await setup(t);
  await f.runner.precheck();
  await f.runner.trigger();
  await f.runner.deliveryReceipt();
  const resumed = await f.resume();
  assert.equal(resumed.phase, "HUMAN_ACK");
  await resumed.humanAck(ack(f.correlationKey));
  await resumed.resolve(f.correlationKey);
  await resumed.resolveReceipt();
  await resumed.finalize();
  assert.equal(
    resumed.evidence.dispatchEvents.filter((e) => e.action === "TRIGGER")
      .length,
    1,
  );
  assert.equal(
    resumed.evidence.dispatchEvents.filter((e) => e.action === "RESOLVE")
      .length,
    1,
  );
  assert.equal(resumed.evidence.resume.resume_count, 1);
  assert.equal(resumed.evidence.synthetic, true);
  assert.equal(f.store().load().state.terminal_status, "FINALIZED");
});

test("resumes a trigger checkpoint against a restarted receiver without repeating trigger", async (t) => {
  const f = await setup(t, "resume-trigger");
  await f.runner.precheck();
  await f.runner.trigger();
  f.receiver.closeAllConnections();
  await new Promise((resolve) => f.receiver.close(resolve));
  const receiver = createSyntheticReceiver({
    output: join(f.dir, "receiver-after-restart.jsonl"),
    ledgerDirectory: join(f.dir, "receipts"),
  });
  await new Promise((resolve) => receiver.listen(0, "127.0.0.1", resolve));
  const provider = createLocalProvider(
    `http://127.0.0.1:${receiver.address().port}/alerts`,
  );
  const resumed = await OnCallDrill.resume(
    { drillId: f.id, correlationKey: f.correlationKey },
    { provider, persistence: f.store() },
  );
  await resumed.deliveryReceipt();
  assert.equal(
    resumed.evidence.dispatchEvents.filter((e) => e.action === "TRIGGER")
      .length,
    1,
  );
  assert.equal(resumed.evidence.receiptEvents[0].verified, true);
  receiver.closeAllConnections();
  await new Promise((resolve) => receiver.close(resolve));
});

test("process crash immediately after trigger delivery is reconciled without a second dispatch", async (t) => {
  const f = await setup(t, "crash-after-trigger");
  await f.runner.precheck();
  f.store().close();
  const script = `import {RunStore} from './scripts/oncall-run-store.mjs'; import {OnCallDrill} from './scripts/oncall-drill.mjs'; import {createLocalProvider} from './scripts/oncall-local-provider.mjs'; const s=new RunStore(${JSON.stringify(f.base)},${JSON.stringify(f.id)}); const p=createLocalProvider(${JSON.stringify(`http://127.0.0.1:${f.receiver.address().port}/alerts`)}); const wrapped={...p,async trigger(payload,options){await p.trigger(payload,options);process.exit(77)}}; const r=await OnCallDrill.resume({drillId:${JSON.stringify(f.id)},correlationKey:${JSON.stringify(f.correlationKey)}},{provider:wrapped,persistence:s}); await r.trigger();`;
  const child = spawn(
    process.execPath,
    [
      "--import",
      "./scripts/oncall-network-guard.mjs",
      "--input-type=module",
      "-e",
      script,
    ],
    { cwd: process.cwd(), stdio: "ignore" },
  );
  const childStatus = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", resolve);
  });
  assert.equal(childStatus, 77);
  const recovered = await f.resume();
  assert.equal(recovered.phase, "TRIGGER");
  await recovered.trigger();
  assert.equal(recovered.phase, "DELIVERY_RECEIPT");
  assert.equal(
    recovered.evidence.dispatchEvents.filter(
      (event) => event.action === "TRIGGER",
    ).length,
    1,
  );
  await recovered.deliveryReceipt();
  const received = readFileSync(join(f.dir, "receiver.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map(JSON.parse);
  assert.equal(
    received.filter((event) => event.eventAction === "trigger").length,
    1,
  );
});

test("process crash immediately after resolve delivery is reconciled without a second resolve", async (t) => {
  const f = await setup(t, "crash-after-resolve");
  await f.runner.precheck();
  await f.runner.trigger();
  await f.runner.deliveryReceipt();
  await f.runner.humanAck(ack(f.correlationKey));
  f.store().close();
  const script = `import {RunStore} from './scripts/oncall-run-store.mjs'; import {OnCallDrill} from './scripts/oncall-drill.mjs'; import {createLocalProvider} from './scripts/oncall-local-provider.mjs'; const s=new RunStore(${JSON.stringify(f.base)},${JSON.stringify(f.id)}); const p=createLocalProvider(${JSON.stringify(`http://127.0.0.1:${f.receiver.address().port}/alerts`)}); const wrapped={...p,async resolve(payload,options){await p.resolve(payload,options);process.exit(79)}}; const r=await OnCallDrill.resume({drillId:${JSON.stringify(f.id)},correlationKey:${JSON.stringify(f.correlationKey)}},{provider:wrapped,persistence:s}); await r.resolve(${JSON.stringify(f.correlationKey)});`;
  const child = spawn(
    process.execPath,
    [
      "--import",
      "./scripts/oncall-network-guard.mjs",
      "--input-type=module",
      "-e",
      script,
    ],
    { cwd: process.cwd(), stdio: "ignore" },
  );
  const childStatus = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", resolve);
  });
  assert.equal(childStatus, 79);
  const recovered = await f.resume();
  assert.equal(recovered.phase, "RESOLVE");
  await recovered.resolve(f.correlationKey);
  assert.equal(recovered.phase, "RESOLVE_RECEIPT");
  const received = readFileSync(join(f.dir, "receiver.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map(JSON.parse);
  assert.equal(
    received.filter((event) => event.eventAction === "resolve").length,
    1,
  );
});

test("resume from ACK and Resolve checkpoints continues at the next phase", async (t) => {
  const f = await setup(t, "resume-resolve");
  await f.runner.precheck();
  await f.runner.trigger();
  await f.runner.deliveryReceipt();
  await f.runner.humanAck(ack(f.correlationKey));
  const afterAck = await f.resume();
  assert.equal(afterAck.phase, "RESOLVE");
  await afterAck.resolve(f.correlationKey);
  const afterResolve = await f.resume();
  assert.equal(afterResolve.phase, "RESOLVE_RECEIPT");
  await afterResolve.resolveReceipt();
  await afterResolve.finalize();
  const state = f.store().load().state;
  assert.equal(state.resume_count, 2);
  assert.equal(state.evidence.resume.events.length, 2);
  assert.equal(state.evidence.resume.state_version, state.state_version);
  assert.equal(
    state.evidence.dispatchEvents.filter((e) => e.action === "RESOLVE").length,
    1,
  );
});

test("crash after evidence finalization checkpoint completes without repeating prior phases", async (t) => {
  const f = await setup(t, "crash-final-evidence");
  await f.runner.precheck();
  await f.runner.trigger();
  await f.runner.deliveryReceipt();
  await f.runner.humanAck(ack(f.correlationKey));
  await f.runner.resolve(f.correlationKey);
  await f.runner.resolveReceipt();
  f.store().close();
  const script = `import {RunStore} from './scripts/oncall-run-store.mjs'; import {OnCallDrill} from './scripts/oncall-drill.mjs'; import {createLocalProvider} from './scripts/oncall-local-provider.mjs'; const s=new RunStore(${JSON.stringify(f.base)},${JSON.stringify(f.id)}); const p=createLocalProvider(${JSON.stringify(`http://127.0.0.1:${f.receiver.address().port}/alerts`)}); const persistence={auditPath:s.auditPath,load:s.load.bind(s),save(snapshot){const v=s.save(snapshot);if(snapshot.current_phase==='EVIDENCE_FINALIZATION'&&snapshot.phase_status==='SUCCEEDED')process.exit(78);return v}}; const r=await OnCallDrill.resume({drillId:${JSON.stringify(f.id)},correlationKey:${JSON.stringify(f.correlationKey)}},{provider:p,persistence}); await r.finalize();`;
  const child = spawn(
    process.execPath,
    [
      "--import",
      "./scripts/oncall-network-guard.mjs",
      "--input-type=module",
      "-e",
      script,
    ],
    { cwd: process.cwd(), stdio: "ignore" },
  );
  const childStatus = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", resolve);
  });
  assert.equal(childStatus, 78);
  const recovered = await f.resume();
  assert.equal(recovered.phase, "COMPLETED");
  assert.equal(recovered.evidence.result, "PASS");
  assert.equal(recovered.evidence.phases.length, 7);
  assert.equal(f.store().load().state.terminal_status, "FINALIZED");
});

test("resume rejects unknown, corrupt, tampered, and mismatched run state", async (t) => {
  const f = await setup(t);
  assert.throws(() => new RunStore(f.base, "unknown"), /RUN_UNKNOWN/);
  await f.runner.precheck();
  const validState = f.store().load().state;
  assert.throws(
    () => validateRunState({ ...validState, schema_version: 99 }),
    /STATE_SCHEMA_INVALID/,
  );
  assert.throws(
    () => validateRunState({ ...validState, completed_phases: ["TRIGGER"] }),
    /STATE_EVIDENCE_INVALID/,
  );
  const stateFile = join(f.dir, "checkpoints", "00000002.json");
  const original = readFileSync(stateFile, "utf8");
  await assert.rejects(
    f.resume({ correlationKey: "drill:wrong" }),
    /RESUME_BINDING_MISMATCH/,
  );
  assert.throws(
    () => f.store().load({ provider: "other-provider" }),
    /RESUME_BINDING_MISMATCH/,
  );
  assert.throws(
    () => f.store().load({ environment: "staging" }),
    /RESUME_BINDING_MISMATCH/,
  );
  assert.throws(
    () => f.store().load({ mode: "LIVE" }),
    /RESUME_BINDING_MISMATCH/,
  );
  await f.store().close();
  await import("node:fs").then(({ writeFileSync }) =>
    writeFileSync(stateFile, original.replace('"ACTIVE"', '"FINALIZED"')),
  );
  assert.throws(() => {
    const s = new RunStore(f.base, f.id, { readOnly: true });
    s.load();
  }, /STATE_INTEGRITY_FAILED/);
});

test("finalized evidence cannot be resumed or cleaned without explicit finalized cleanup", async (t) => {
  const f = await setup(t, "finalized-resume");
  await f.runner.precheck();
  await f.runner.trigger();
  await f.runner.deliveryReceipt();
  await f.runner.humanAck(ack(f.correlationKey));
  await f.runner.resolve(f.correlationKey);
  await f.runner.resolveReceipt();
  await f.runner.finalize();
  await assert.rejects(
    OnCallDrill.resume(
      { drillId: f.id, correlationKey: f.correlationKey },
      { provider: f.provider, persistence: f.store() },
    ),
    /RUN_TERMINAL/,
  );
  assert.throws(() => f.store().cleanup(), /EVIDENCE_RETENTION_REQUIRED/);
});

test("state writer leaves no committed revision when interrupted before atomic rename", async (t) => {
  const f = await setup(t);
  await f.runner.precheck();
  const latest = f.store().load().state.state_version;
  assert.equal(latest >= 2, true);
  assert.deepEqual(
    PHASES.slice(0, f.runner.evidence.phases.length),
    f.runner.evidence.phases.map((p) => p.phase),
  );
  const temp = join(f.dir, "atomic-revision.json");
  assert.throws(() =>
    atomicWrite(
      temp,
      { payload: "test" },
      {
        beforeRename() {
          throw new Error("simulated process interruption");
        },
      },
    ),
  );
  const { existsSync, readdirSync } = await import("node:fs");
  assert.equal(existsSync(temp), false);
  assert.equal(
    readdirSync(f.dir).some(
      (name) => name.includes("atomic-revision.json.") && name.endsWith(".tmp"),
    ),
    false,
  );
});
