import { request } from "node:http";
import { dispatchNotification } from "./wal-watchdog.mjs";

// Deliberately no DNS, proxy, redirect, TLS or arbitrary host support.
export function assertLoopbackUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("LOCAL_ENDPOINT_REQUIRED");
  }
  if (
    url.protocol !== "http:" ||
    url.hostname !== "127.0.0.1" ||
    !url.port ||
    url.username ||
    url.password ||
    url.hash
  )
    throw new Error("LOCAL_ENDPOINT_REQUIRED");
  return url;
}

export function loopbackFetch(value, options = {}) {
  const url = assertLoopbackUrl(value);
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: options.method ?? "GET",
        headers: options.headers,
        signal: options.signal,
        agent: false,
      },
      (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          body += chunk;
          if (body.length > 16384) req.destroy(new Error("RECEIPT_TOO_LARGE"));
        });
        response.on("error", reject);
        response.on("end", () =>
          resolve({
            ok: response.statusCode >= 200 && response.statusCode < 300,
            status: response.statusCode,
            json: async () => JSON.parse(body),
          }),
        );
      },
    );
    req.on("error", reject);
    req.end(options.body);
  });
}

/**
 * Provider contract: trigger(payload, {signal}), getReceipt(key, {signal}),
 * resolve(payload, {signal}), getResolveReceipt(key, {signal}).
 * Optional acknowledge() requires capabilities.acknowledge=true; transport
 * acceptance never supplies human ACK. Receipts bind key/action/incident ref.
 * This implementation offers local readback only, no provider human ACK API.
 */
export function createLocalProvider(endpoint) {
  const target = assertLoopbackUrl(endpoint);
  if (target.pathname !== "/alerts" || target.search)
    throw new Error("LOCAL_ENDPOINT_REQUIRED");
  const send = (payload, { signal }) =>
    dispatchNotification(target, payload, {
      fetchImpl: (url, options) => loopbackFetch(url, { ...options, signal }),
    });
  const read = async (key, action, { signal }) => {
    const url = new URL("/receipts", target);
    url.searchParams.set("key", key);
    url.searchParams.set("action", action);
    const response = await loopbackFetch(url, { signal });
    if (!response.ok) throw new Error("RECEIPT_MISSING");
    const receipt = await response.json();
    return {
      ...receipt,
      providerIncidentRef: receipt.incidentKey,
      evidenceType: "local_provider_receipt",
    };
  };
  return Object.freeze({
    id: "local-http",
    scope: "loopback",
    capabilities: Object.freeze({
      trigger: true,
      receipt: true,
      acknowledge: false,
      resolve: true,
      resolveReceipt: true,
    }),
    trigger: send,
    getReceipt: (key, options) => read(key, "trigger", options),
    resolve: send,
    getResolveReceipt: (key, options) => read(key, "resolve", options),
  });
}
