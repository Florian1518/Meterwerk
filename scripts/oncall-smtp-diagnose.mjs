import net from "node:net";
import SMTPConnection from "nodemailer/lib/smtp-connection";
import { smtpConfiguration } from "./oncall-smtp-config.mjs";
import { smtpOptions } from "./oncall-smtp-transport.mjs";
import { smtpVerifyErrorClass } from "./oncall-smtp-verify.mjs";

const METHODS = [
  "PLAIN",
  "LOGIN",
  "CRAM-MD5",
  "XOAUTH2",
  "OAUTHBEARER",
  "EXTERNAL",
  "GSSAPI",
  "NTLM",
  "DIGEST-MD5",
  "SCRAM-SHA-1",
  "SCRAM-SHA-256",
];
// Preserve only protocol numbers and a small diagnostic vocabulary. Arbitrary
// reply text (including unknown tokens, addresses and encoded AUTH) is discarded.
export function sanitizeReply(reply, config = {}) {
  if (typeof reply !== "string") return null;
  let value = reply.slice(0, 4096);
  const secrets = [config.user, config.password].filter(Boolean);
  if (config.user && config.password)
    secrets.push(
      `\0${config.user}\0${config.password}`,
      `${config.user}\0${config.user}\0${config.password}`,
    );
  for (const secret of secrets
    .flatMap((s) => [s, Buffer.from(s).toString("base64")])
    .sort((a, b) => b.length - a.length))
    value = value.split(secret).join("[REDACTED]");
  const words = new Set(
    "authentication credentials invalid failed failure unsuccessful successful succeeded accepted rejected denied access username password incorrect required temporarily unavailable service closing connection server error mechanism unsupported not supported login please try again later rate limit exceeded too many attempts account disabled locked authentication-failed".split(
      " ",
    ),
  );
  return value
    .split(/\s+/)
    .slice(0, 50)
    .map((word, index) => {
      if (index === 0 && /^[245][0-9]{2}$/.test(word)) return word;
      if (index === 1 && /^[245]\.\d{1,3}\.\d{1,3}$/.test(word)) return word;
      return words.has(word.toLowerCase()) ? word : "[REDACTED]";
    })
    .join(" ");
}

export function safeSmtpError(error, config) {
  const codes = [
    "EAUTH",
    "ENOAUTH",
    "EDNS",
    "ENOTFOUND",
    "EAI_AGAIN",
    "ETLS",
    "ESOCKET",
    "ECONNECTION",
    "ECONNREFUSED",
    "ECONNRESET",
    "EHOSTUNREACH",
    "ENETUNREACH",
    "ETIMEDOUT",
    "EPROTOCOL",
    "CERT_HAS_EXPIRED",
    "DEPTH_ZERO_SELF_SIGNED_CERT",
    "ERR_TLS_CERT_ALTNAME_INVALID",
    "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  ];
  const response = sanitizeReply(error?.response, config);
  return {
    errorClass: smtpVerifyErrorClass(error),
    nodemailerCode: codes.includes(error?.code) ? error.code : "UNKNOWN",
    command: /^(AUTH (PLAIN|LOGIN|CRAM-MD5)|CONN|EHLO|HELO|STARTTLS|API)$/.test(
      error?.command ?? "",
    )
      ? error.command
      : null,
    responseCode:
      Number.isInteger(error?.responseCode) &&
      error.responseCode >= 200 &&
      error.responseCode <= 599
        ? error.responseCode
        : null,
    enhancedStatusCode:
      response?.match(/^[245]\d{2} ([245]\.\d{1,3}\.\d{1,3})(?: |$)/)?.[1] ??
      null,
    response,
  };
}

// Pure connect/login authentication check. No composer, envelope or send API.
// Private observation fields are pinned to Nodemailer 10.5.0 and covered by
// loopback protocol tests. Never log the connection, errors or EHLO transcript.
export async function diagnoseAttempt(
  config,
  method,
  { Connection = SMTPConnection, connect = net.connect } = {},
) {
  const result = {
    method,
    ok: false,
    dns: "NOT_OBSERVED",
    tcp: "NOT_OBSERVED",
    tls: "NOT_OBSERVED",
    tlsVersion: null,
    certificate: "NOT_OBSERVED",
    offeredAuth: [],
    actualAuth: null,
  };
  let socket,
    connection,
    timer,
    stage = "DNS";
  return new Promise((resolve) => {
    let finished = false;
    const finish = (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      const tlsSocket = connection?._socket;
      if (tlsSocket?.encrypted && tlsSocket.authorized === true) {
        result.tls = "PASSED";
        result.certificate = "PASSED";
        const version = tlsSocket.getProtocol?.();
        result.tlsVersion = ["TLSv1.2", "TLSv1.3"].includes(version)
          ? version
          : null;
      }
      result.actualAuth = METHODS.includes(connection?._authMethod)
        ? connection._authMethod
        : null;
      if (error) {
        Object.assign(result, safeSmtpError(error, config));
        if (stage === "DNS" && result.errorClass === "DNS")
          result.dns = "FAILED";
        if (
          stage === "TCP" ||
          (result.errorClass === "TCP" && result.tcp !== "PASSED")
        )
          result.tcp = "FAILED";
        if (result.errorClass === "TLS") {
          result.tls = "FAILED";
          if (
            /CERT|SELF_SIGNED|VERIFY_LEAF/.test(String(error.code)) ||
            /certificate|self.signed|unable to verify/i.test(
              String(error.message),
            )
          )
            result.certificate = "FAILED";
        }
      } else {
        result.ok = true;
        const reply = sanitizeReply(connection?.lastServerResponse, config);
        result.response = reply;
        result.responseCode = /^235(?: |$)/.test(reply ?? "") ? 235 : null;
        result.enhancedStatusCode =
          reply?.match(/^235 (2\.\d{1,3}\.\d{1,3})(?: |$)/)?.[1] ?? null;
        result.command = result.actualAuth ? `AUTH ${result.actualAuth}` : null;
      }
      try {
        connection?.close();
      } catch {
        /* no raw cleanup errors */
      }
      socket?.destroy();
      resolve(result);
    };
    timer = setTimeout(
      () =>
        finish({
          code: "ETIMEDOUT",
          command:
            stage === "AUTH" && METHODS.includes(connection?._authMethod)
              ? `AUTH ${connection._authMethod}`
              : "CONN",
        }),
      30000,
    );
    try {
      socket = connect({ host: config.host, port: config.port });
      socket.once("lookup", (error) => {
        result.dns = error ? "FAILED" : "PASSED";
        if (!error) stage = "TCP";
      });
      socket.once("error", finish);
      socket.once("connect", () => {
        if (finished) {
          socket.destroy();
          return;
        }
        result.tcp = "PASSED";
        stage = "TLS";
        connection = new Connection({
          ...smtpOptions(config),
          connection: socket,
        });
        connection.once("error", finish);
        connection.once("end", () =>
          finish({ code: "ECONNECTION", command: "CONN" }),
        );
        connection.connect((error) => {
          if (finished) return;
          if (error) return finish(error);
          if (!connection.secure || connection._socket?.authorized !== true)
            return finish({ code: "ETLS", command: "STARTTLS" });
          stage = "AUTH";
          result.offeredAuth = [
            ...new Set(
              (connection._ehloLines ?? []).flatMap((line) =>
                /^AUTH[\s=]/i.test(line)
                  ? line
                      .slice(5)
                      .toUpperCase()
                      .split(/[\s=]+/)
                      .filter((value) => METHODS.includes(value))
                  : [],
              ),
            ),
          ];
          if (method !== "AUTO" && !result.offeredAuth.includes(method)) {
            result.skipped = "NOT_ADVERTISED";
            return finish({ code: "ENOAUTH", command: "API" });
          }
          connection.login(
            {
              user: config.user,
              pass: config.password,
              method: method === "AUTO" ? undefined : method,
            },
            finish,
          );
        });
      });
    } catch (error) {
      finish(error);
    }
  });
}

export async function diagnoseSmtp({
  env = process.env,
  attempt = diagnoseAttempt,
} = {}) {
  let config;
  try {
    if (env.ONCALL_EMAIL_SEND !== "false") throw new Error("CONFIG");
    config = smtpConfiguration(env);
  } catch {
    return {
      ok: false,
      errorClass: "CONFIG",
      attempts: [],
      message: "NO EMAIL SENT",
    };
  }
  const attempts = [];
  for (const method of ["AUTO", "LOGIN", "PLAIN"]) {
    if (method !== "AUTO" && !attempts[0].offeredAuth.includes(method)) {
      attempts.push({ method, ok: false, skipped: "NOT_ADVERTISED" });
      continue;
    }
    attempts.push(await attempt(config, method));
  }
  return {
    ok: attempts.some((a) => a.ok),
    attempts,
    recommendation:
      !attempts[0].ok && attempts.find((a) => a.method === "LOGIN")?.ok
        ? "Set ONCALL_SMTP_AUTH_METHOD=LOGIN for this provider; no configuration changed."
        : attempts
              .filter((a) => !a.skipped)
              .every((a) => a.errorClass === "AUTH")
          ? "All attempted methods failed AUTH: very likely credentials or a separate SMTP password must be checked."
          : null,
    message: "NO EMAIL SENT",
  };
}
