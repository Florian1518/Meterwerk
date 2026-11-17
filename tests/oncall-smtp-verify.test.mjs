import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import net from "node:net";
import tls from "node:tls";
import nodemailer from "nodemailer";
import SMTPConnection from "nodemailer/lib/smtp-connection";
import {
  diagnoseAttempt,
  diagnoseSmtp,
  safeSmtpError,
  sanitizeReply,
} from "../scripts/oncall-smtp-diagnose.mjs";
import { smtpConfiguration } from "../scripts/oncall-smtp-config.mjs";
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
    { implicit: true, loginOnly: true },
  ]) {
    await t.test(JSON.stringify(scenario), async (t) => {
      const commands = [],
        sockets = new Set();
      function protocol(socket, secure, greet = true) {
        sockets.add(socket);
        socket.on("error", () => {});
        socket.on("close", () => sockets.delete(socket));
        if (greet) socket.write("220 local fixture\r\n");
        let buffer = "",
          loginStep = 0;
        socket.on("data", (chunk) => {
          buffer += chunk.toString();
          while (buffer.includes("\r\n")) {
            const end = buffer.indexOf("\r\n"),
              line = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            if (loginStep) {
              if (loginStep === 1) {
                loginStep = 2;
                socket.write("334 UGFzc3dvcmQ6\r\n");
              } else {
                loginStep = 0;
                socket.write(
                  scenario.rejectAuth
                    ? "535 5.7.8 Authentication failed\r\n"
                    : "235 2.7.0 Authentication successful\r\n",
                );
              }
              continue;
            }
            const verb = line.split(" ")[0];
            commands.push(verb); // Never retain AUTH payloads.
            if (verb === "EHLO")
              socket.write(
                `250-local.fixture\r\n${!secure && !scenario.noStartTls ? "250-STARTTLS\r\n" : ""}${scenario.noAuth ? "250 OK" : "250 AUTH PLAIN LOGIN"}\r\n`,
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
            } else if (line === "AUTH LOGIN") {
              loginStep = 1;
              socket.write("334 VXNlcm5hbWU6\r\n");
            } else if (verb === "AUTH")
              socket.write(
                scenario.rejectAuth || scenario.noAuth || scenario.loginOnly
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
          scenario.loginOnly ||
          scenario.untrusted ||
          scenario.noStartTls ||
          scenario.noAuth
        ),
      );
      if (scenario.rejectAuth || scenario.noAuth)
        assert.equal(result.errorClass, "AUTH");
      if (scenario.untrusted) assert.equal(result.errorClass, "TLS");
      if (result.ok) assert.ok(commands.includes("AUTH"));
      const diagnostic = await diagnoseAttempt(
        smtpConfiguration({
          ...fixture(),
          ONCALL_SMTP_PORT: String(server.address().port),
          ONCALL_SMTP_SECURE: String(!!scenario.implicit),
        }),
        "AUTO",
        {
          Connection: class extends SMTPConnection {
            constructor(options) {
              super({
                ...options,
                tls: {
                  ...options.tls,
                  ...(scenario.untrusted ? {} : { ca: credentials.cert }),
                },
              });
            }
            send() {
              assert.fail("no envelope allowed");
            }
          },
        },
      );
      assert.equal(diagnostic.ok, result.ok);
      assert.equal(diagnostic.tcp, "PASSED");
      if (scenario.untrusted) assert.equal(diagnostic.certificate, "FAILED");
      if (diagnostic.ok) {
        assert.equal(diagnostic.actualAuth, "PLAIN");
        assert.deepEqual(diagnostic.offeredAuth, ["PLAIN", "LOGIN"]);
        assert.equal(diagnostic.certificate, "PASSED");
        assert.match(diagnostic.tlsVersion, /^TLSv1\.[23]$/);
      }
      const full = await diagnoseSmtp({
        env: {
          ...fixture(),
          ONCALL_SMTP_PORT: String(server.address().port),
          ONCALL_SMTP_SECURE: String(!!scenario.implicit),
        },
        attempt: (config, method) =>
          diagnoseAttempt(config, method, {
            Connection: class extends SMTPConnection {
              constructor(options) {
                super({
                  ...options,
                  tls: {
                    ...options.tls,
                    ...(scenario.untrusted ? {} : { ca: credentials.cert }),
                  },
                });
              }
              send() {
                assert.fail("no envelope");
              }
            },
          }),
      });
      if (scenario.loginOnly) {
        assert.deepEqual(
          full.attempts.map((a) => a.ok),
          [false, true, false],
        );
        assert.deepEqual(
          full.attempts.map((a) => a.actualAuth),
          ["PLAIN", "LOGIN", "PLAIN"],
        );
        assert.match(full.recommendation, /ONCALL_SMTP_AUTH_METHOD=LOGIN/);
      }
      assert.ok(!commands.some((c) => ["MAIL", "RCPT", "DATA"].includes(c)));
      assert.ok(!JSON.stringify(result).includes("synthetic-test-password"));
    });
  }
});

test("auth selection AUTO/LOGIN/PLAIN/CRAM-MD5, invalid values fail closed", async () => {
  for (const method of [undefined, "AUTO", "LOGIN", "PLAIN", "CRAM-MD5"]) {
    const env = { ...fixture(), ONCALL_SMTP_AUTH_METHOD: method };
    await verifySmtp({
      env,
      createTransport(options) {
        assert.equal(
          options.authMethod,
          !method || method === "AUTO" ? undefined : method,
        );
        return {
          verify: async () => true,
          sendMail() {
            assert.fail("no sendMail");
          },
          close() {},
        };
      },
    });
  }
  for (const method of ["", "login", "XOAUTH2", "LOGIN\nPLAIN"]) {
    const env = { ...fixture(), ONCALL_SMTP_AUTH_METHOD: method };
    assert.throws(() => smtpConfiguration(env), /SMTP_AUTH_METHOD_INVALID/);
    assert.equal(
      (
        await diagnoseSmtp({
          env,
          attempt() {
            assert.fail("no network");
          },
        })
      ).errorClass,
      "CONFIG",
    );
  }
});

test("sequential isolated AUTO LOGIN PLAIN attempts and recommendation", async () => {
  const calls = [];
  const env = fixture();
  const result = await diagnoseSmtp({
    env,
    async attempt(config, method) {
      calls.push(method);
      return {
        method,
        offeredAuth: ["PLAIN", "LOGIN"],
        ok: method === "LOGIN",
        ...(method !== "LOGIN" ? { errorClass: "AUTH" } : {}),
      };
    },
  });
  assert.deepEqual(calls, ["AUTO", "LOGIN", "PLAIN"]);
  assert.match(result.recommendation, /ONCALL_SMTP_AUTH_METHOD=LOGIN/);
  assert.equal(env.ONCALL_SMTP_AUTH_METHOD, undefined);
  assert.equal(env.ONCALL_EMAIL_SEND, "false");
  const rejected = await diagnoseSmtp({
    env,
    async attempt(config, method) {
      return {
        method,
        offeredAuth: ["PLAIN", "LOGIN"],
        ok: false,
        errorClass: "AUTH",
      };
    },
  });
  assert.match(rejected.recommendation, /separate SMTP password/);
  const missing = await diagnoseSmtp({
    env,
    async attempt(config, method) {
      return { method, offeredAuth: [], ok: false, errorClass: "TLS" };
    },
  });
  assert.equal(missing.attempts[1].skipped, "NOT_ADVERTISED");
});

test("sanitized error reports redact secrets, base64, tokens and arbitrary commands", () => {
  const config = smtpConfiguration(fixture());
  const tokens = [
    config.user,
    config.password,
    Buffer.from(config.password).toString("base64"),
    Buffer.from(`\0${config.user}\0${config.password}`).toString("base64"),
    "arbitrary-token-123",
    "BearerSecret",
  ];
  const report = safeSmtpError(
    {
      code: "EAUTH",
      command: "AUTH PLAIN",
      responseCode: 535,
      response: `535 5.7.8 Authentication credentials invalid ${tokens.join(" ")}`,
      message: tokens.join(" "),
    },
    config,
  );
  assert.equal(report.errorClass, "AUTH");
  assert.equal(report.nodemailerCode, "EAUTH");
  assert.equal(report.command, "AUTH PLAIN");
  assert.equal(report.responseCode, 535);
  assert.equal(report.enhancedStatusCode, "5.7.8");
  for (const token of tokens)
    assert.ok(!JSON.stringify(report).includes(token));
  assert.equal(
    safeSmtpError({ command: "AUTH PLAIN secret", code: "secret" }, config)
      .command,
    null,
  );
  assert.equal(
    sanitizeReply("535 5.7.8 password", { password: "password" }),
    "535 5.7.8 [REDACTED]",
  );
  for (const file of [
    "oncall-smtp-diagnose.mjs",
    "oncall-email-diagnose-cli.mjs",
  ])
    assert.doesNotMatch(
      readFileSync(new URL(`../scripts/${file}`, import.meta.url), "utf8"),
      /\.sendMail\s*\(|\.send\s*\(|MAIL FROM|RCPT TO/,
    );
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
