// Preload only for offline validation, never imported by the product runtime.
import net from "node:net";
import tls from "node:tls";
import dns from "node:dns";
import dgram from "node:dgram";
import { syncBuiltinESMExports } from "node:module";

const counts = { allowedLoopbackConnections: 0, blockedConnections: 0 };
export const networkGuardStats = () => ({ ...counts });
function deny() {
  counts.blockedConnections++;
  throw new Error("OFFLINE_NETWORK_BLOCKED");
}
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const normalized = Array.isArray(args[0]) ? args[0] : args;
  const first = normalized[0];
  const host = typeof first === "object" ? first.host : normalized[1];
  if (host !== "127.0.0.1" || (typeof first === "object" && first.path)) deny();
  counts.allowedLoopbackConnections++;
  return connect.apply(this, args);
};
const tlsConnect = tls.connect;
tls.connect = function (options, ...rest) {
  if (
    !options ||
    typeof options !== "object" ||
    options.rejectUnauthorized === false ||
    (options.socket
      ? options.socket.remoteAddress !== "127.0.0.1" ||
        (options.host && options.host !== "127.0.0.1")
      : options.host !== "127.0.0.1")
  )
    deny();
  return tlsConnect.call(this, options, ...rest);
};
dgram.createSocket = deny;
dns.lookup = (hostname, options, callback) => {
  if (hostname !== "127.0.0.1") deny();
  const cb = typeof options === "function" ? options : callback;
  queueMicrotask(() =>
    options?.all
      ? cb(null, [{ address: "127.0.0.1", family: 4 }])
      : cb(null, "127.0.0.1", 4),
  );
};
dns.promises.lookup = async (hostname, options) => {
  if (hostname !== "127.0.0.1") deny();
  return options?.all
    ? [{ address: "127.0.0.1", family: 4 }]
    : { address: "127.0.0.1", family: 4 };
};
for (const name of Object.keys(dns)) {
  if (name.startsWith("resolve") && typeof dns[name] === "function")
    dns[name] = deny;
}
for (const name of Object.keys(dns.promises)) {
  if (name.startsWith("resolve") && typeof dns.promises[name] === "function")
    dns.promises[name] = async () => deny();
}
const originalFetch = globalThis.fetch;
globalThis.fetch = (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (
    url.protocol !== "http:" ||
    url.hostname !== "127.0.0.1" ||
    url.username ||
    url.password
  )
    deny();
  return originalFetch(input, { ...options, redirect: "error" });
};
syncBuiltinESMExports();
