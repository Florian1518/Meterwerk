# Operatives Abnahmepaket – Non-Production

Konsolidierungsstand: 25.11.2026 UTC. Referenz technische Phase 3: Master `edb5a614dbe11adfa1de49ec1a42d6cf6c5f6f1c`.

**PHASE 3 TECHNICAL ACCEPTANCE: CLOSED.** Die formale technische Abnahme bleibt geschlossen: **13 PASSED, 0 PARTIAL, 3 PENDING, 2 BLOCKED**. Dieses Paket ändert oder entwertet keine angenommene Technical-Acceptance-Evidence.

**PHASE 3 OPERATIONAL PREPARATION: READY.**

**PHASE 3 OPERATIONAL ACCEPTANCE: PENDING EXTERNAL VALIDATION.**

Verbindlich sind die [Gesamtbewertung mit einziger externer Restpunktliste und Abschlussreihenfolge](ASSESSMENT.md) und der [Evidence Index](EVIDENCE-INDEX.md).

## Core Alerting

**CORE ALERTING OPERATIONAL ACCEPTANCE: PASSED** für den getesteten providerneutralen Non-Production-HTTP-Pfad. Die Tests treiben die bestehende Watchdog-Klassifikation und Payload-Erzeugung an, senden Trigger und Resolve an den vorhandenen lokalen `synthetic-webhook-receiver.mjs`, prüfen Empfangs-Receipt, Severity/Priority, stabilen Incident-/Dedup-Key, HTTP-/Timeoutfehler und append-only Fehler-Audit. Der Receiver ist eine Test-/selbst betreibbare HTTP-Schnittstelle; dieser PASS behauptet weder externe Providerzustellung noch reale menschliche Bereitschaft.

**OPTIONAL PAGERDUTY PROVIDER VALIDATION: NOT PERFORMED.** Kein PagerDuty-Account oder Credential ist vorausgesetzt. Der separate PagerDuty Events API v2 Adapter und dessen Offline-Vertragstests bleiben optional verfügbar; keine echte Provideranfrage wurde ausgeführt. PagerDuty-Validierung blockiert den Core-Status nicht.

Operational RPO- und RTO-Testziele sind ≤300 s beziehungsweise ≤4 h. Es sind freigegebene Testziele, keine Vertrags- oder SLA-Zusagen. Die Evidence-Retention ist mit mindestens 90 Tagen angesetzt; Store und Zugriff bleiben im jeweiligen Messlauf zu genehmigen.

## Statusmatrix

| Bereich                                           | Status                   | Abgrenzung / nächste Voraussetzung                                                                  |
| ------------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------- |
| Phase 3 technische Acceptance                     | CLOSED                   | 13 PASSED / 0 PARTIAL / 3 PENDING / 2 BLOCKED; geschlossen                                          |
| Core provider-neutral HTTP Alerting               | PASSED                   | Automatisierter isolierter Receiver-Test; keine externe Zustellung oder On-call-Aussage             |
| Trigger/Resolve, Severity/Priority, Dedup-Key     | PASSED                   | Payload- und Receiver-Vertrag automatisiert geprüft                                                 |
| Transportfehler, Timeout und Fehler-Audit         | PASSED                   | Fail-closed; vorhandene Route wiederholt nicht automatisch (ein Versuch)                            |
| Optional PagerDuty Provider Validation            | NOT PERFORMED            | Kein Account/Secret; keine Voraussetzung für Core-Acceptance                                        |
| Human External Notification / Human-On-Call Drill | PASSED                   | [Run 4](RUN-4-ACCEPTANCE.md): reale Primary-Kette, Resolve, FINALIZED / PASS                        |
| Operational/SLA Alert Response                    | PENDING                  | Primary-Pfad Run 4 PASSED; allgemeine Bereitschafts-/SLA-Ziele nicht abgenommen                     |
| Operational RPO/RTO Plan                          | READY FOR APPROVAL       | Testziele freigegeben; repräsentative Quelle, Recovery-Umgebung und Messscope gesondert freizugeben |
| Operational/SLA RPO/RTO                           | PENDING                  | Kein repräsentativer operativer Messlauf                                                            |
| IAM Least Privilege | BLOCKED - Storage/Recovery scope | Reale Minimalrechtevalidierung fuer den IONOS Storage-/Recovery-Prinzipal fehlt; VPS OS Least Privilege separat PASSED |
| Staging Recovery preparation                      | READY                    | Runbook, evidence schema and local validate-only preflight prepared; no external execution claimed  |
| Staging Recovery execution | BLOCKED – DB/offsite sub-scope PASSED | Real IONOS versioned readback and isolated PostgreSQL 17 DB restore passed on 2026-12-09; full approved Staging recovery and IAM least-privilege validation remain open |
| Vertragliche SLA-Abnahme                          | NOT ASSESSED             | Keine Vertragszahlen oder SLA-Abnahme behauptet                                                     |
| Operational Preparation                           | READY                    | Run-spezifische Recovery-Freigaben fehlen                                                           |
| Hardware Validation                               | PENDING – separat später | Kein Hardwarebeleg; kein Blocker dieser Non-Production-Closure                                      |

## Vorhandene Implementierung und Tests

Der Core-Pfad verwendet [Watchdog](../../scripts/wal-watchdog.mjs), dessen bereits vorhandenen providerneutralen HTTP-Dispatcher und [synthetischen Webhook-Receiver](../../scripts/synthetic-webhook-receiver.mjs). Der Receiver bindet für den automatisierten Drill an Loopback und schreibt Empfangsereignisse in ein separates JSONL-Testlog. Dieser lokale Lauf ist zulässige Core-Alerting-Testevidence, aber kein externer Receipt. PagerDuty-spezifische Adapterdateien bleiben optional und werden offline mit gemockten Antworten geprüft.

Die bestehenden Watchdog-Tests decken fünf isolierte Fehlerklassifikationen, sichere Payload-Erzeugung, Trigger-/Resolve-Paar, Prioritäts- und Korrelationserhalt, Fehlerbehandlung, einmaligen Sendversuch ohne Retry sowie Recovery ohne ACK-bedingtes Health-Clear ab. Kein PagerDuty-Key und keine externe Nachricht wurden verwendet.

## Verbleibende externe/operative Arbeit

Der Human-Drill hat eine [konkrete Operator-Ausführungskarte](HUMAN-ON-CALL-EXECUTION.md)
mit TEST-Trigger/Resolve, Eskalation und Fehlerfällen sowie eine
[versionierte Evidence-Ergänzung](HUMAN-ON-CALL-EVIDENCE.md).
Die Karten bleiben Vorbereitung; [Run 4](RUN-4-ACCEPTANCE.md) belegt die reale erfolgreiche Ausführung.

Die einzige verbindliche Restpunktliste und Reihenfolge stehen in der [Gesamtbewertung](ASSESSMENT.md). Konkrete Betreiberinputs und Freigaben stehen als Nächstes an; die Planerstellung ist abgeschlossen. Der Human-Drill ist im Primary-Scope PASSED. Das [Staging-Runbook](STAGING-RECOVERY-RUNBOOK.md) beschreibt das Verfahren; seine Vorlage bleibt NOT_EXECUTED/BLOCKED.

## Grenzen und Validierung

In dieser Dokumentationskonsolidierung keine echte externe Provideranfrage, kein Production-Zugriff, keine Kundendaten, Hardware, IAM-/Bucket-Policy-, Credential-, ContractUserId- oder Staging-Recovery-Änderung. Die Workflow-Schedule des akzeptierten Watchdogs blieb unverändert.

Die relevanten Node-Tests sind `tests/wal-offsite.test.mjs`, `tests/wal-watchdog.test.mjs` und `tests/pagerduty-events-v2.test.mjs`. Die bestehende CI führt den WAL-/Watchdog-Testumfang aus; PagerDuty-Adaptertests sind Offline-Vertragstests ohne Credential und ohne externe Anfrage.

Reale Staging-Recovery-Vorbereitung: [Execution Package](RECOVERY-EXECUTION-PACKAGE.md), v2-Preflight und leerer Run-State. Preparation READY; Execution BLOCKED; keine reale RPO-/RTO-Messung.
