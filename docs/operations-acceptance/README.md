# Operatives Abnahmepaket – Non-Production

Planstand: 12.11.2026. Referenz: Master `edb5a614dbe11adfa1de49ec1a42d6cf6c5f6f1c`. Zeitangaben: UTC.

**Phase 3 Technical Acceptance: PASSED WITH EXTERNAL OPERATIONAL BLOCKERS.** Die technische Abnahme bleibt formal geschlossen: **13 PASSED, 0 PARTIAL, 3 PENDING, 2 BLOCKED**. Dieses Paket öffnet keine technische Acceptance-Evidence erneut und ist keine operative Abnahme oder Vertrags-/SLA-Zusage.

Die RPO-≤300 s und RTO-≤4 h Ziele sind für den geplanten Non-Production-Drill freigegebene **Testziele**, keine vertraglichen oder SLA-Verpflichtungen. Weitere vorgeschlagene Timingwerte bleiben ungenehmigt. Das Testziel für Evidence-Retention ist mindestens 90 Tage; konkreter Store und Löschregeln bedürfen weiter Freigabe.

## Lieferumfang

1. [Notification-Architektur und PagerDuty Events API v2 Adapter](NOTIFICATION-ARCHITECTURE.md).
2. [Externer Notification- und menschlicher On-call-Drill](ON-CALL-DRILL.md).
3. [Operative RPO- und RTO-Messpläne](RPO-RTO-PLAN.md).
4. [Go/No-Go, Ziele und benötigte Freigaben](APPROVALS-AND-GATES.md).
5. [Evidence-Schema](EVIDENCE-SCHEMA.md) und [leere Vorlage](evidence-template.json).

Der Adapter/Probe ist vorbereitet und ausschließlich offline mit gemockten Providerantworten getestet. **Kein PagerDuty-Request und kein realer Drill wurden ausgeführt.** `null`, leere Listen und `NOT_EXECUTED` in der Vorlage bleiben fehlende Evidence.

## Finale Statusmatrix dieses Vorbereitungsschritts

| Bereich                                             | Status                                    | Verbleibende Voraussetzung                                                                                                 |
| --------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Geschlossene technische Phase 3                     | PASSED WITH EXTERNAL OPERATIONAL BLOCKERS | Unverändert; 13 PASSED / 0 PARTIAL / 3 PENDING / 2 BLOCKED                                                                 |
| PagerDuty Non-Production Providerprobe              | READY FOR EXECUTION / BLOCKED ON SECRET   | Secret `PAGERDUTY_ROUTING_KEY`; Probe erzeugt nur einen einzelnen STALE_PIPELINE-Testtrigger                               |
| Vollständiger External Notification / On-call Drill | PENDING                                   | PagerDuty-Service/Route, Empfänger, Drillrollen, Zeitfenster, externe Receipt-/Readback-Evidence und unabhängiger Observer |
| Operational RPO/RTO Plan                            | READY FOR APPROVAL                        | Testziele ≤300 s / ≤4 h genehmigt; repräsentative Quelle, Recovery-Umgebung und Messscope noch freizugeben                 |
| Operational/SLA RPO/RTO                             | PENDING                                   | Kein repräsentativer operativer Messlauf                                                                                   |
| Operational/SLA Alert Response                      | PENDING                                   | Kein repräsentativer externer On-call-Lauf                                                                                 |
| IAM Least Privilege                                 | BLOCKED                                   | Reale IONOS ContractUserId erforderlich; kein Workaround                                                                   |
| Staging Recovery                                    | BLOCKED                                   | Genehmigte Quelle und Principal erforderlich; kein Workaround                                                              |
| Vertragliche SLA-Abnahme                            | NOT ASSESSED                              | Keine Vertragszahlen oder SLA-Abnahme behauptet                                                                            |

## Nächster Betreiberauftrag

1. Im PagerDuty Non-Production-Service eine **Events API v2** Integration anlegen und deren Integration Key sicher erzeugen.
2. Im GitHub Repository `Florian1518/Meterwerk` unter **Settings → Secrets and variables → Actions → New repository secret** den Namen `PAGERDUTY_ROUTING_KEY` setzen und den Key ausschließlich direkt im Secret-Feld einfügen. Key nicht in Git, Chat, Shell-Kommando, Log oder Artefakt kopieren.
3. Nach reviewed publication des Workflows im Default-Branch und nach Secret-Provisionierung die einzelne Probe manuell auslösen:

```sh
gh workflow run pagerduty-non-production-probe.yml --repo Florian1518/Meterwerk --ref master --field confirm_non_production_only=true
```

Die Workflow-Ausführung beweist höchstens Providerannahme; Events API v2 HTTP 202 ist weder bestätigte Operatorzustellung noch menschliches ACK. Danach sind der vollständige STALE_PIPELINE-Drill sowie RPO/RTO-Messläufe mit separaten Scope-/Rollenfreigaben durchzuführen.

## Grenzen

Keine Änderung an Production, Kundendaten, Hardware, IAM-/Bucket-Policies, ContractUserId, Staging Recovery, akzeptierter Phase-3-Implementierung, Watchdog-Zeitplan oder vorhandener IONOS-Evidence. Kein Providerkonto und kein Secret wurde erstellt, gesucht oder gelesen.

## Validierung

Die Änderung hat eine eigene Node-Testsuite für Offline-Schema, Redaction, Credentials, HTTP-/Timeout-/Antwortfehler, Audit-Append, ACK-ohne-Healthclear und Workflow-Gates. Weitere Dokumentations-, Format-, Secret-Scan- und Konsistenzchecks sind vor Abschluss auszuführen. Es wurde keine externe Nachricht gesendet.
