import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import net from "node:net";
import tls from "node:tls";
import nodemailer from "nodemailer";
import {
  verifySmtp,
  smtpVerifyErrorClass,
} from "../scripts/oncall-smtp-verify.mjs";
import { EMAIL_PLAN } from "../scripts/oncall-email-provider.mjs";
import { networkGuardStats } from "../scripts/oncall-network-guard.mjs";
const fixture = () => ({
  ONCALL_EMAIL_PROVIDER: "smtp",
  ONCALL_SMTP_HOST: "127.0.0.1",
  ONCALL_SMTP_PORT: "2525",
  ONCALL_SMTP_SECURE: "false",
  ONCALL_SMTP_USER: "synthetic-test-user",
  ONCALL_SMTP_PASSWORD: "synthetic-test-password",
  ONCALL_EMAIL_FROM: EMAIL_PLAN.email_from,
  ONCALL_EMAIL_PRIMARY: EMAIL_PLAN.primary_recipient,
  ONCALL_EMAIL_BACKUP: EMAIL_PLAN.backup_recipient,
  ONCALL_EMAIL_SEND: "false",
});

test("verify only, strict TLS, mandatory authentication, no send or live switch", async () => {
  let calls = 0,
    closed = 0;
  const env = fixture();
  const result = await verifySmtp({
    env,
    createTransport(options) {
      assert.equal(options.forceAuth, true);
      assert.equal(options.tls.rejectUnauthorized, true);
      assert.equal(options.requireTLS, true);
      assert.equal(options.ignoreTLS, false);
      assert.equal(options.opportunisticTLS, false);
      assert.equal(options.logger, false);
      assert.equal(options.debug, false);
      assert.equal(options.pool, false);
      assert.equal(options.auth.user, env.ONCALL_SMTP_USER);
      return {
        verify: async () => {
          calls++;
          return true;
        },
        sendMail: () => assert.fail("must never send"),
        close: () => closed++,
      };
    },
  });
  assert.deepEqual(result, { ok: true });
  assert.equal(calls, 1);
  assert.equal(closed, 1);
  assert.equal(env.ONCALL_EMAIL_SEND, "false");
});

test("missing config, missing/true send switch and invalid credentials fail before transport", async () => {
  for (const patch of [
    { ONCALL_EMAIL_SEND: "true" },
    { ONCALL_EMAIL_SEND: undefined },
    { ONCALL_SMTP_PASSWORD: "" },
    { ONCALL_SMTP_HOST: "" },
  ]) {
    assert.deepEqual(
      await verifySmtp({
        env: { ...fixture(), ...patch },
        createTransport: () => assert.fail("no connection"),
      }),
      { ok: false, errorClass: "CONFIG" },
    );
  }
});

for (const [code, errorClass] of [
  ["EDNS", "DNS"],
  ["ECONNREFUSED", "TCP"],
  ["ETLS", "TLS"],
  ["CERT_HAS_EXPIRED", "TLS"],
  ["EAUTH", "AUTH"],
  ["EPROTOCOL", "SMTP"],
  ["ETIMEDOUT", "SMTP"],
]) {
  test(`redacted ${errorClass} failure for ${code}, no retry`, async () => {
    let calls = 0;
    const result = await verifySmtp({
      env: fixture(),
      createTransport: () => ({
        verify: async () => {
          calls++;
          throw Object.assign(new Error("synthetic-test-password"), { code });
        },
        close() {},
      }),
    });
    assert.deepEqual(result, { ok: false, errorClass });
    assert.equal(calls, 1);
    assert.ok(!JSON.stringify(result).includes("synthetic-test-password"));
  });
}

test("wrapped socket certificate errors classified TLS without returning message", () => {
  assert.equal(
    smtpVerifyErrorClass({
      code: "ESOCKET",
      message: "self-signed certificate secret-test-value",
    }),
    "TLS",
  );
});

test("CLI rejects arguments and absent environment without networking or raw secrets", () => {
  for (const args of [[], ["--send"]]) {
    const child = spawnSync(
      process.execPath,
      [
        "--import",
        "./scripts/oncall-network-guard.mjs",
        "scripts/oncall-email-verify-cli.mjs",
        ...args,
      ],
      {
        env: { ...process.env, ...fixture(), ONCALL_SMTP_PASSWORD: "" },
        encoding: "utf8",
      },
    );
    assert.equal(child.status, 1);
    assert.equal(
      child.stderr.trim(),
      "SMTP CONNECTIVITY/AUTH: FAILED (CONFIG); NO EMAIL SENT",
    );
  }
});

test("real Nodemailer verify against TLS/STARTTLS loopback sends AUTH and never MAIL/RCPT/DATA", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "smtp-verify-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const key = join(dir, "key.pem"),
    cert = join(dir, "cert.pem");
  const openssl =
    process.platform === "win32"
      ? "C:/Program Files/Git/usr/bin/openssl.exe"
      : "openssl";
  const generated = spawnSync(
    openssl,
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      key,
      "-out",
      cert,
      "-days",
      "1",
      "-subj",
      "/CN=127.0.0.1",
      "-addext",
      "subjectAltName=IP:127.0.0.1",
    ],
    { encoding: "utf8" },
  );
  assert.equal(generated.status, 0);
  const credentials = { key: readFileSync(key), cert: readFileSync(cert) };
  for (const scenario of [
    { implicit: true },
    { implicit: false },
    { implicit: true, rejectAuth: true },
    { implicit: true, untrusted: true },
    { implicit: false, noStartTls: true },
    { implicit: true, noAuth: true },
  ]) {
    await t.test(JSON.stringify(scenario), async (t) => {
      const commands = [],
        sockets = new Set();
      function protocol(socket, secure, greet = true) {
        sockets.add(socket);
        socket.on("error", () => {});
        socket.on("close", () => sockets.delete(socket));
        if (greet) socket.write("220 local fixture\r\n");
        let buffer = "";
        socket.on("data", (chunk) => {
          buffer += chunk.toString();
          while (buffer.includes("\r\n")) {
            const end = buffer.indexOf("\r\n"),
              line = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            const verb = line.split(" ")[0];
            commands.push(verb); // Never retain AUTH payloads.
            if (verb === "EHLO")
              socket.write(
                `250-local.fixture\r\n${!secure && !scenario.noStartTls ? "250-STARTTLS\r\n" : ""}${scenario.noAuth ? "250 OK" : "250 AUTH PLAIN"}\r\n`,
              );
            else if (verb === "STARTTLS" && !scenario.noStartTls) {
              socket.removeAllListeners("data");
              socket.write("220 upgrade\r\n", () =>
                protocol(
                  new tls.TLSSocket(socket, {
                    isServer: true,
                    secureContext: tls.createSecureContext(credentials),
                  }),
                  true,
                  false,
                ),
              );
              return;
            } else if (verb === "AUTH")
              socket.write(
                scenario.rejectAuth || scenario.noAuth
                  ? "535 synthetic-test-password\r\n"
                  : "235 authenticated\r\n",
              );
            else if (verb === "QUIT") socket.end("221 goodbye\r\n");
            else socket.write("500 unsupported\r\n");
          }
        });
      }
      const server = scenario.implicit
        ? tls.createServer(credentials, (s) => protocol(s, true))
        : net.createServer((s) => protocol(s, false));
      server.on("tlsClientError", () => {});
      await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
      t.after(async () => {
        for (const socket of sockets) socket.destroy();
        await new Promise((resolve) => server.close(resolve));
      });
      const result = await verifySmtp({
        env: {
          ...fixture(),
          ONCALL_SMTP_PORT: String(server.address().port),
          ONCALL_SMTP_SECURE: String(!!scenario.implicit),
        },
        createTransport: (options) =>
          nodemailer.createTransport({
            ...options,
            tls: {
              ...options.tls,
              ...(scenario.untrusted ? {} : { ca: credentials.cert }),
            },
          }),
      });
      assert.equal(
        result.ok,
        !(
          scenario.rejectAuth ||
          scenario.untrusted ||
          scenario.noStartTls ||
          scenario.noAuth
        ),
      );
      if (scenario.rejectAuth || scenario.noAuth)
        assert.equal(result.errorClass, "AUTH");
      if (scenario.untrusted) assert.equal(result.errorClass, "TLS");
      if (result.ok) assert.ok(commands.includes("AUTH"));
      assert.ok(!commands.some((c) => ["MAIL", "RCPT", "DATA"].includes(c)));
      assert.ok(!JSON.stringify(result).includes("synthetic-test-password"));
    });
  }
});

test("existing guard still rejects external connectivity", () => {
  const before = networkGuardStats();
  assert.throws(
    () => net.connect({ host: "192.0.2.1", port: 25 }),
    /OFFLINE_NETWORK_BLOCKED/,
  );
  assert.throws(
    () => tls.connect({ host: "192.0.2.1", port: 465 }),
    /OFFLINE_NETWORK_BLOCKED/,
  );
  assert.equal(
    networkGuardStats().blockedConnections,
    before.blockedConnections + 2,
  );
});
