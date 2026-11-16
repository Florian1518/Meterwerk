import nodemailer from "nodemailer";
import { smtpConfiguration } from "./oncall-smtp-config.mjs";
import { smtpOptions } from "./oncall-smtp-transport.mjs";

// Never return raw library errors, server replies, hostnames or credentials.
export function smtpVerifyErrorClass(error) {
  const code = String(error?.code ?? "");
  if (code === "EAUTH" || code === "ENOAUTH") return "AUTH";
  if (["EDNS", "ENOTFOUND", "EAI_AGAIN"].includes(code)) return "DNS";
  if (
    code === "ETLS" ||
    /CERT|TLS|SSL/.test(code) ||
    /certificate|self.signed|tls|ssl|unable to verify/i.test(
      String(error?.message ?? ""),
    )
  )
    return "TLS";
  if (
    [
      "ECONNECTION",
      "ECONNREFUSED",
      "ECONNRESET",
      "EHOSTUNREACH",
      "ENETUNREACH",
      "ESOCKET",
    ].includes(code)
  )
    return "TCP";
  if (code === "ETIMEDOUT") return error?.command === "CONN" ? "TCP" : "SMTP";
  return "SMTP";
}

// Explicit external connectivity action. No RunStore, approval or message exists here.
export async function verifySmtp({
  env = process.env,
  createTransport = nodemailer.createTransport,
} = {}) {
  let config;
  try {
    if (env.ONCALL_EMAIL_SEND !== "false")
      return { ok: false, errorClass: "CONFIG" };
    config = smtpConfiguration(env);
  } catch {
    return { ok: false, errorClass: "CONFIG" };
  }
  let transport;
  try {
    transport = createTransport({
      ...smtpOptions(config),
      auth: { user: config.user, pass: config.password },
      // verify() otherwise may succeed without AUTH when the server does not advertise it.
      forceAuth: true,
      pool: false,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    const verified = await transport.verify();
    return verified === true ? { ok: true } : { ok: false, errorClass: "SMTP" };
  } catch (error) {
    return { ok: false, errorClass: smtpVerifyErrorClass(error) };
  } finally {
    try {
      transport?.close();
    } catch {
      /* No raw cleanup error may escape. */
    }
  }
}
