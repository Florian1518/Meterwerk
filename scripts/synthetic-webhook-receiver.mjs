import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { atomicWrite, readSealed, seal } from "./oncall-run-store.mjs";
import { join } from "node:path";

const classifications = new Set([
  "UPLOAD_OR_VERIFICATION_FAILURE",
  "STALE_PIPELINE",
  "WAL_GAP",
  "CIPHERTEXT_HASH_MISMATCH",
  "PLAINTEXT_HASH_MISMATCH",
  "STARTUP_WAL_GATE_PENDING",
  "ARCHIVE_FAILURE",
  "PIPELINE_FAILURE",
  "WATCHDOG_INFRASTRUCTURE_FAILURE",
  "NOTIFICATION_DELIVERY_FAILED",
]);
export function createSyntheticReceiver({ output, ledgerDirectory }) {
  const incidents = new Map();
  if (!output) throw new Error("SYNTHETIC_RECEIVER_CONFIGURATION_REQUIRED");
  mkdirSync(dirname(output), { recursive: true });
  if (ledgerDirectory)
    mkdirSync(ledgerDirectory, { recursive: true, mode: 0o700 });
  const ledgerFile = (key, action) =>
    ledgerDirectory &&
    join(
      ledgerDirectory,
      `${createHash("sha256").update(`${key}:${action}`).digest("hex")}.json`,
    );
  const loadReceipt = (key, action) => {
    const file = ledgerFile(key, action);
    if (!file) return incidents.get(key)?.[action];
    if (!existsSync(file)) return undefined;
    try {
      const { data } = readSealed(file);
      if (
        data.key !== key ||
        data.action !== action ||
        data.receipt.payloadSha256 !== data.payloadSha256
      )
        throw new Error();
      const prior = incidents.get(key) ?? {};
      incidents.set(key, {
        ...prior,
        incidentId: data.incidentId,
        [action]: data.receipt,
      });
      return data.receipt;
    } catch {
      throw new Error("RECEIPT_LEDGER_INVALID");
    }
  };

  const server = createServer((request, response) => {
    if (request.method === "GET" && request.url?.startsWith("/receipts?")) {
      const query = new URL(request.url, "http://127.0.0.1").searchParams;
      let receipt;
      try {
        receipt = loadReceipt(query.get("key"), query.get("action"));
      } catch {
        response.writeHead(500).end();
        return;
      }
      if (!["trigger", "resolve"].includes(query.get("action")) || !receipt) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ...receipt, incidentCount: 1 }));
      return;
    }
    if (request.method !== "POST" || request.url !== "/alerts") {
      response.writeHead(404).end();
      return;
    }
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 8192) request.destroy();
    });
    request.on("end", () => {
      try {
        const payload = JSON.parse(body);
        const expectedKeys = [
          "classification",
          "context",
          "correlationId",
          "environment",
          "eventAction",
          "incidentKey",
          "priority",
          "severity",
          "timestamp",
        ];
        if (
          payload.environment !== "synthetic" ||
          typeof payload.timestamp !== "string" ||
          !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(payload.timestamp) ||
          !Number.isFinite(Date.parse(payload.timestamp)) ||
          new Date(payload.timestamp).toISOString() !== payload.timestamp ||
          !classifications.has(payload.classification) ||
          typeof payload.context !== "string" ||
          typeof payload.correlationId !== "string" ||
          !/^[A-Za-z0-9._:-]{1,120}$/.test(payload.correlationId) ||
          payload.incidentKey !== payload.correlationId ||
          !["trigger", "resolve"].includes(payload.eventAction) ||
          payload.severity !==
            (payload.eventAction === "trigger" ? "critical" : "info") ||
          payload.priority !==
            (payload.eventAction === "trigger" ? "high" : "normal") ||
          Object.keys(payload).sort().join("\0") !== expectedKeys.join("\0")
        ) {
          response.writeHead(400).end();
          return;
        }
        const prior = incidents.get(payload.incidentKey) ?? {
          incidentId: loadReceipt(payload.incidentKey, "trigger")
            ?.providerIncidentRef,
          trigger: loadReceipt(payload.incidentKey, "trigger"),
          resolve: loadReceipt(payload.incidentKey, "resolve"),
        };
        if (
          (payload.eventAction === "trigger" && prior.trigger) ||
          (payload.eventAction === "resolve" &&
            (!prior.trigger || prior.resolve))
        ) {
          response.writeHead(409).end();
          return;
        }
        const receivedAt = new Date().toISOString();
        const payloadSha256 = createHash("sha256")
          .update(JSON.stringify(payload))
          .digest("hex");
        const receipt = {
          accepted: true,
          correlationId: payload.correlationId,
          incidentKey: payload.incidentKey,
          eventAction: payload.eventAction,
          receivedAt,
          receiverId: "synthetic-receiver",
          providerIncidentRef: prior.incidentId ?? payload.incidentKey,
          payloadSha256,
        };
        if (ledgerDirectory) {
          const action = payload.eventAction;
          atomicWrite(
            ledgerFile(payload.incidentKey, action),
            seal({
              key: payload.incidentKey,
              action,
              incidentId: prior.incidentId ?? payload.incidentKey,
              payloadSha256,
              receipt,
            }),
          );
        }
        appendFileSync(
          output,
          `${JSON.stringify({ ...payload, receivedAt })}\n`,
          { mode: 0o600 },
        );
        incidents.set(payload.incidentKey, {
          ...prior,
          incidentId: prior.incidentId ?? payload.incidentKey,
          [payload.eventAction]: receipt,
        });
        response.writeHead(202, { "content-type": "application/json" });
        response.end(
          JSON.stringify({
            accepted: true,
            correlationId: payload.correlationId,
            incidentKey: payload.incidentKey,
            eventAction: payload.eventAction,
            receivedAt,
            receiverId: "synthetic-receiver",
            providerIncidentRef: receipt.providerIncidentRef,
            payloadSha256,
          }),
        );
      } catch {
        response.writeHead(400).end();
      }
    });
  });

  return server;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const readyFile = process.env.SYNTHETIC_RECEIVER_READY_FILE;
  if (!readyFile) throw new Error("SYNTHETIC_RECEIVER_CONFIGURATION_REQUIRED");
  const server = createSyntheticReceiver({
    output: process.env.SYNTHETIC_RECEIVER_LOG,
  });
  server.listen(
    Number(process.env.SYNTHETIC_RECEIVER_PORT ?? 0),
    "127.0.0.1",
    () => {
      writeFileSync(readyFile, String(server.address().port) + "\n", {
        mode: 0o600,
      });
    },
  );
  process.on("SIGTERM", () => server.close(() => process.exit(0)));
}
