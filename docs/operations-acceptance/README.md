# Operatives Abnahmepaket – Non-Production

Planstand: 12.11.2026. Referenz technische Phase 3: Master `edb5a614dbe11adfa1de49ec1a42d6cf6c5f6f1c`.

**Phase 3 Technical Acceptance: PASSED WITH EXTERNAL OPERATIONAL BLOCKERS.** Die formale technische Abnahme bleibt geschlossen: **13 PASSED, 0 PARTIAL, 3 PENDING, 2 BLOCKED**. Dieses Paket ändert oder entwertet keine angenommene Technical-Acceptance-Evidence.

## Core Alerting

**CORE ALERTING OPERATIONAL ACCEPTANCE: PASSED** für den getesteten providerneutralen Non-Production-HTTP-Pfad. Die Tests treiben die bestehende Watchdog-Klassifikation und Payload-Erzeugung an, senden Trigger und Resolve an den vorhandenen lokalen `synthetic-webhook-receiver.mjs`, prüfen Empfangs-Receipt, Severity/Priority, stabilen Incident-/Dedup-Key, HTTP-/Timeoutfehler und append-only Fehler-Audit. Der Receiver ist eine Test-/selbst betreibbare HTTP-Schnittstelle; dieser PASS behauptet weder externe Providerzustellung noch reale menschliche Bereitschaft.

**OPTIONAL PAGERDUTY PROVIDER VALIDATION: NOT PERFORMED.** Kein PagerDuty-Account oder Credential ist vorausgesetzt. Der separate PagerDuty Events API v2 Adapter und dessen Offline-Vertragstests bleiben optional verfügbar; keine echte Provideranfrage wurde ausgeführt. PagerDuty-Validierung blockiert den Core-Status nicht.

Operational RPO- und RTO-Testziele sind ≤300 s beziehungsweise ≤4 h. Es sind freigegebene Testziele, keine Vertrags- oder SLA-Zusagen. Die Evidence-Retention ist mit mindestens 90 Tagen angesetzt; Store und Zugriff bleiben im jeweiligen Messlauf zu genehmigen.

## Statusmatrix

| Bereich                                                            | Status                                    | Abgrenzung / nächste Voraussetzung                                                                  |
| ------------------------------------------------------------------ | ----------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Phase 3 technische Acceptance                                      | PASSED WITH EXTERNAL OPERATIONAL BLOCKERS | 13 PASSED / 0 PARTIAL / 3 PENDING / 2 BLOCKED; geschlossen                                          |
| Core provider-neutral HTTP Alerting                                | PASSED                                    | Automatisierter isolierter Receiver-Test; keine externe Zustellung oder On-call-Aussage             |
| Trigger/Resolve, Severity/Priority, Dedup-Key                      | PASSED                                    | Payload- und Receiver-Vertrag automatisiert geprüft                                                 |
| Transportfehler, Timeout und Fehler-Audit                          | PASSED                                    | Fail-closed; vorhandene Route wiederholt nicht automatisch (ein Versuch)                            |
| Optional PagerDuty Provider Validation                             | NOT PERFORMED                             | Kein Account/Secret; keine Voraussetzung für Core-Acceptance                                        |
| Repräsentativer menschlicher External Notification / On-call Drill | PENDING                                   | Genehmigter externer Kanal, Operator/Observer, Zeitfenster und echte Receipt-/ACK-Evidence nötig    |
| Operational/SLA Alert Response                                     | PENDING                                   | Kein realer Bereitschaftslauf; lokaler Receiver misst keine menschliche Reaktion                    |
| Operational RPO/RTO Plan                                           | READY FOR APPROVAL                        | Testziele freigegeben; repräsentative Quelle, Recovery-Umgebung und Messscope gesondert freizugeben |
| Operational/SLA RPO/RTO                                            | PENDING                                   | Kein repräsentativer operativer Messlauf                                                            |
| IAM Least Privilege                                                | BLOCKED                                   | `IAM LEAST PRIVILEGE: BLOCKED – awaiting real IONOS ContractUserId`; kein Workaround                |
| Staging Recovery preparation                                       | READY                                     | Runbook, evidence schema and local validate-only preflight prepared; no external execution claimed  |
| Staging Recovery execution                                         | BLOCKED                                   | Awaiting approved source/principal; IAM least-privilege status remains separately blocked           |
| Vertragliche SLA-Abnahme                                           | NOT ASSESSED                              | Keine Vertragszahlen oder SLA-Abnahme behauptet                                                     |

## Vorhandene Implementierung und Tests

Der Core-Pfad verwendet [Watchdog](../../scripts/wal-watchdog.mjs), dessen bereits vorhandenen providerneutralen HTTP-Dispatcher und [synthetischen Webhook-Receiver](../../scripts/synthetic-webhook-receiver.mjs). Der Receiver bindet für den automatisierten Drill an Loopback und schreibt Empfangsereignisse in ein separates JSONL-Testlog. Dieser lokale Lauf ist zulässige Core-Alerting-Testevidence, aber kein externer Receipt. PagerDuty-spezifische Adapterdateien bleiben optional und werden offline mit gemockten Antworten geprüft.

Die bestehenden Watchdog-Tests decken fünf isolierte Fehlerklassifikationen, sichere Payload-Erzeugung, Trigger-/Resolve-Paar, Prioritäts- und Korrelationserhalt, Fehlerbehandlung, einmaligen Sendversuch ohne Retry sowie Recovery ohne ACK-bedingtes Health-Clear ab. Kein PagerDuty-Key und keine externe Nachricht wurden verwendet.

## Verbleibende externe/operative Arbeit

Der nächste passende Schritt ist ein separat genehmigter menschlicher On-call-Drill über einen vorhandenen, vom Betreiber freigegebenen externen Kanal. Das kann PagerDuty sein, ist aber optional; ein selbst betriebener Webhook oder anderer freigegebener Kanal ist ebenfalls möglich. Ohne externen Kanal bleibt menschliche Zustellung/ACK pending, während Core Alerting abgeschlossen ist.

Operational RPO/RTO benötigen eine eigene repräsentative, autorisierte Non-Production-Messung. Die historischen technischen Baselines sind keine SLA-Evidence. IAM und Staging Recovery bleiben aus ihren dokumentierten Autorisierungsgründen blockiert.

The executable Staging preparation is in [the Staging Recovery runbook](STAGING-RECOVERY-RUNBOOK.md), with a `NOT_EXECUTED` evidence template and a side-effect-free, validate-only preflight. The existing local restore command remains restricted to loopback `test` databases and is not a remote-Staging restore tool. The real execution remains blocked until an approved non-production source, isolated target, scoped principal, and change authorization are provided.

## Grenzen und Validierung

Keine echte externe Provideranfrage, kein Production-Zugriff, keine Kundendaten, Hardware, IAM-/Bucket-Policy-, Credential-, ContractUserId- oder Staging-Recovery-Änderung. Die Workflow-Schedule des akzeptierten Watchdogs blieb unverändert.

Die relevanten Node-Tests sind `tests/wal-offsite.test.mjs`, `tests/wal-watchdog.test.mjs` und `tests/pagerduty-events-v2.test.mjs`. Die bestehende CI führt den WAL-/Watchdog-Testumfang aus; PagerDuty-Adaptertests sind Offline-Vertragstests ohne Credential und ohne externe Anfrage.
