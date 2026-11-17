import SMTPConnection from "nodemailer/lib/smtp-connection";
import MailComposer from "nodemailer/lib/mail-composer";

export function smtpOptions(config) {
  return {
    authMethod: config.authMethod === "AUTO" ? undefined : config.authMethod,
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: !config.secure,
    ignoreTLS: false,
    opportunisticTLS: false,
    tls: { rejectUnauthorized: true, minVersion: "TLSv1.2" },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 10000,
    dnsTimeout: 10000,
    logger: false,
    debug: false,
    transactionLog: false,
    name: "meterwerk-drill.invalid",
  };
}

// Only allowlisted codes cross this boundary; never persist server replies/errors.
export function transportFailure(error, submitted) {
  if (error?.code === "EAUTH")
    return { transport_result: "AUTH_FAILED", ambiguity_state: "NONE" };
  if (
    Number.isInteger(error?.responseCode) &&
    error.responseCode >= 400 &&
    error.responseCode <= 599
  )
    return { transport_result: "SMTP_REJECTED", ambiguity_state: "NONE" };
  return {
    transport_result:
      error?.code === "ETIMEDOUT" ? "TIMEOUT" : "CONNECTION_FAILED",
    ambiguity_state: submitted ? "OPERATOR_REVIEW_REQUIRED" : "NONE",
  };
}

export async function sendSmtp({
  config,
  mail,
  signal,
  beforeEnvelope,
  timeoutMs = 10000,
  Connection = SMTPConnection,
}) {
  const message = await new MailComposer({
    from: mail.from,
    to: mail.to,
    subject: mail.subject,
    text: mail.body,
    messageId: mail.messageId,
    date: new Date(mail.timestamp),
    disableFileAccess: true,
    disableUrlAccess: true,
    headers: {
      "X-Meterwerk-Drill": mail.drillId,
      "X-Meterwerk-Correlation": mail.correlationKey,
    },
  })
    .compile()
    .build();
  return new Promise((resolve) => {
    let connection,
      timer,
      settled = false,
      submitted = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      connection?.close();
      resolve(result);
    };
    const error = (err) => finish(transportFailure(err, submitted));
    const abort = () => error({ code: "ETIMEDOUT" });
    try {
      if (signal?.aborted) return abort();
      connection = new Connection(smtpOptions(config));
      connection.on("error", error);
      connection.on("end", () => {
        if (!settled) error({ code: "ECONNECTION" });
      });
      signal?.addEventListener("abort", abort, { once: true });
      timer = setTimeout(abort, timeoutMs);
      connection.connect((err) => {
        if (settled) return;
        if (err) return error(err);
        // Credentials are never sent unless Nodemailer confirms an encrypted channel.
        if (!connection.secure) return error({ code: "ETLS" });
        connection.login(
          {
            user: config.user,
            pass: config.password,
            method:
              config.authMethod === "AUTO" ? undefined : config.authMethod,
          },
          (err) => {
            if (settled) return;
            if (err) return error(err);
            try {
              beforeEnvelope();
            } catch {
              return finish({
                transport_result: "GATE_REVOKED",
                ambiguity_state: "NONE",
              });
            }
            submitted = true;
            connection.send(
              { from: mail.from, to: [mail.to] },
              message,
              (err, info) => {
                if (settled) return;
                if (err) return error(err);
                if (
                  info?.accepted?.length !== 1 ||
                  info.accepted[0] !== mail.to ||
                  info.rejected?.length
                )
                  return finish({
                    transport_result: "AMBIGUOUS",
                    ambiguity_state: "OPERATOR_REVIEW_REQUIRED",
                  });
                finish({
                  transport_result: "SMTP_ACCEPTED",
                  ambiguity_state: "NONE",
                });
              },
            );
          },
        );
      });
    } catch (err) {
      error(err);
    }
  });
}
