# Testhandbuch

| Kategorie        | Befehl                                              | Voraussetzung                            | Ergebnis                                  |
| ---------------- | --------------------------------------------------- | ---------------------------------------- | ----------------------------------------- |
| Unit/Server      | `pnpm test`                                         | keine externe DB                         | alle Vitest-Tests grün                    |
| Type/Lint/Format | `pnpm typecheck`, `pnpm lint`, `pnpm format:check`  | Dependencies                             | keine Fehler                              |
| Integration      | `pnpm test:integration`                             | isolierte lokale Demo-DB, Migration/Seed | DB-Tests grün; sonst nicht bestanden      |
| HTTP/API         | `pnpm test:http`                                    | laufendes `APP_URL`                      | HTTP-Verträge grün                        |
| Browser          | `pnpm test:e2e`                                     | laufender Web-Stack/Browser              | Playwright-Abnahme                        |
| Security         | `pnpm security:regression`, `pnpm security:secrets` | keine Prod-Daten                         | Security-Suite/Scan                       |
| DR/Backup        | `pnpm dr:regression`                                | überwiegend pure Tests                   | Registry/Restore-Guards                   |
| Offline-Codegen  | `pnpm db:generate:offline-test`                     | Prisma-Schema, keine DB-URL              | Lokaler Client-Code, keine Verbindung     |
| DR-Regression    | `pnpm test:recovery`                                | Kein DB-Server/keine `DATABASE_URL`      | Recovery-Regeln, Preflight, Backup-Guards |
| Demo/Staging     | `pnpm demo:verify-all`                              | DEMO/TEST + `DATABASE_URL`               | Demo-Verify, optional Smoke               |
| Smoke            | `pnpm smoke:staging`                                | `SMOKE_BASE_URL`                         | Live/Ready/Build-Info                     |
| Build            | `pnpm build`                                        | Dependencies                             | Produktionsbuild                          |

`pnpm db:generate:offline-test` uses the isolated `prisma.codegen.config.ts`, which supplies the schema but no datasource URL; it only generates local Prisma Client source and does not connect to PostgreSQL. The ordinary `pnpm db:generate` and runtime configuration are unchanged. The DR unit suites replace the database module with a throwing proxy and assert that `DATABASE_URL` is absent, so importing server recovery rules cannot open a connection. Passing these tests validates software logic only; it is not recovery, RPO/RTO, Staging, or SLA evidence.

Performance-Skripte liefern nur gemessene Werte; keine Skalierungsergebnisse aus Smoke-Tests ableiten. Hardware-, MQTT-TLS-, Modbus- und Gateway-Tests verwenden Simulatoren. Physische Zähler, RS485, M-Bus, W-MBus, LoRaWAN und Hersteller-APIs sind nicht real validiert.
