import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";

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
export function createSyntheticReceiver({ output }) {
  const incidents = new Map();
  if (!output) throw new Error("SYNTHETIC_RECEIVER_CONFIGURATION_REQUIRED");
  mkdirSync(dirname(output), { recursive: true });

  const server = createServer((request, response) => {
    if (request.method === "GET" && request.url?.startsWith("/receipts?")) {
      const query = new URL(request.url, "http://127.0.0.1").searchParams;
      const incident = incidents.get(query.get("key"));
      const receipt = incident?.[query.get("action")];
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
        const prior = incidents.get(payload.incidentKey);
        if (
          (payload.eventAction === "trigger" && prior) ||
          (payload.eventAction === "resolve" && (!prior || prior.resolve))
        ) {
          response.writeHead(409).end();
          return;
        }
        const receivedAt = new Date().toISOString();
        const receipt = {
          accepted: true,
          correlationId: payload.correlationId,
          incidentKey: payload.incidentKey,
          eventAction: payload.eventAction,
          receivedAt,
          receiverId: "synthetic-receiver",
        };
        appendFileSync(
          output,
          `${JSON.stringify({ ...payload, receivedAt })}\n`,
          { mode: 0o600 },
        );
        incidents.set(payload.incidentKey, {
          ...prior,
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
