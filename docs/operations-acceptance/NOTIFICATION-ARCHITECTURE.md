# Operative Notification-Architektur

Aktueller Status und einzige externe Restpunktliste: [Gesamtbewertung](ASSESSMENT.md). Nachweisklassifizierung: [Evidence Index](EVIDENCE-INDEX.md).

[Paket und Status](README.md) · [Freigaben](APPROVALS-AND-GATES.md)

## Bestehender providerneutraler Core-Pfad

| Baustein                                                               | Verhalten                                                                                                                                                                                                    | Abnahmegrenze                                                                                               |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| [Watchdog](../../scripts/wal-watchdog.mjs)                             | Klassifiziert isolierte Pipeline-Beobachtungen; erstellt allowlist-basierte synthetische Benachrichtigung mit UTC, Klasse, Context, `eventAction`, `severity`, `priority`, `incidentKey` und `correlationId` | Nur `environment=synthetic`; Kontext wird redigiert und begrenzt                                            |
| HTTP-Dispatcher                                                        | POST an konfigurierten HTTP(S)-Webhook; begrenzter Timeout; Response muss `accepted=true`, identische Korrelation und Incident-Key/Aktion sowie gültiges UTC-Receipt bestätigen                              | Ein Versuch pro Dispatch; keine automatischen Retries implementiert. Fehler bleiben Fehler                  |
| [Synthetischer Receiver](../../scripts/synthetic-webhook-receiver.mjs) | Akzeptiert nur das definierte Payload-Schema, prüft Trigger/Resolve, Severity/Priority und Korrelation, hängt Receipt im JSONL an                                                                            | Lokaler/selbst betriebener Receiver ist Testbeleg, kein externer Zustell- oder Human-Receipt                |
| Fehler-Audit                                                           | `dispatchAndAudit` hängt erfolgreiche Alerts beziehungsweise `NOTIFICATION_DELIVERY_FAILED` als neue Zeile an                                                                                                | Append-only im lokalen Evidence-Verzeichnis; kein manipulationssicherer Auditdienst                         |
| ACK / Health                                                           | Bestehendes ACK ist ein separater Auditdatensatz; Notification-Acknowledge verändert technische Health nicht. Health wird erst durch frische erfolgreiche Beobachtung healthy                                | Kein automatischer ACK und kein automatisches Health-Clear durch Alert-Auflösung                            |
| [PagerDuty Adapter](../../scripts/pagerduty-events-v2.mjs)             | Optionaler Events API v2 Trigger-Adapter, separat vom Core-Webhook                                                                                                                                           | Kein Account/Credential vorausgesetzt; echte Providervalidierung ist nicht erfolgt und blockiert Core nicht |

## Normalisiertes Test-Payload

- `environment`: fest `synthetic`; keine Production-Auswahl.
- `timestamp`: UTC-Zeit des auslösenden bzw. auflösenden Zustands.
- `classification`: nur bekannte Watchdog-Klassen.
- `eventAction`: `trigger` oder `resolve`.
- `incidentKey` und `correlationId`: derselbe stabile Incident-Key, auch beim Resolve.
- `severity` / `priority`: Trigger `critical` / `high`; Resolve `info` / `normal` im internen synthetischen Vertrag. Das ist keine externe Provider- oder Betriebspriorität.
- `context`: kurze Diagnose, Redaction und Größenlimit; keine Secrets oder Kundendaten.

Der lokale Receiver prüft diese Felder und spiegelt Aktion, Schlüssel und Empfangszeit im Receipt. Eine falsche Response, HTTP-Fehler oder Timeout wird nicht als Erfolg behandelt. Der Dispatcher wiederholt nicht automatisch. `dispatchAndAudit` hält den fehlgeschlagenen Versuch mit einem begrenzten Fehlercode fest; keine rohe Transportfehlermeldung wird protokolliert.

## Core-Testweg

`tests/wal-watchdog.test.mjs` injiziert fünf synthetische Fehlerbedingungen, lässt die vorhandene Klassifikation und Payload-Erzeugung laufen und versendet Trigger an den separat gestarteten Loopback-Receiver. Nach bestätigter Health-Recovery wird jeweils ein Resolve mit demselben Incident-Key getestet. Weitere Tests prüfen Payload-Redaction, HTTP 503, Timeout, einmaligen Versuch, append-only Fehler-Audit und das Ausbleiben eines erfolgreichen ALERT bei Transportfehler.

Dies ist eine automatisierte Acceptance des Core-Alert-Transportvertrags auf einem lokalen HTTP-Testempfänger. Sie belegt nicht, dass eine externe Nachrichtenplattform, ein Mobilgerät oder eine Bereitschaftsperson erreicht wurde. Dafür bleibt ein separater repräsentativer menschlicher Drill erforderlich.

## Optionale PagerDuty-Integration

Der PagerDuty Events API v2 Adapter bleibt isoliert vorhanden. Seine Tests verwenden gemockte Antworten und umfassen keinen echten Anbieterrequest. Er stellt ein Trigger-Event mit stabiler Deduplizierung, Environment, Klassifikation, UTC und allowlist-basierter Diagnostik bereit. HTTP 202 wird nur als Providerannahme gewertet, niemals als bestätigte Zustellung oder Operator-ACK. Resolve/ACK gegen PagerDuty ist hier nicht integriert.

**OPTIONAL PAGERDUTY PROVIDER VALIDATION: NOT PERFORMED.** Kein Account, Secret oder Providerbetrieb ist Voraussetzung für Core Alerting. Wenn Meterwerk später einen PagerDuty-Test beauftragt, ist der Integration Key ausschließlich über den genehmigten Secret Store bereitzustellen; keine Credentials ins Repository oder in Logs.

## Unveränderte Grenzen

Für den [Human-Drill](HUMAN-ON-CALL-EXECUTION.md) sind externes Trigger/Resolve,
authentifizierter Receipt/ACK und Incident-Readback gemeinsam erforderlich.
Die Watchdog-CLI ist kein fertiger Drill-Runner: Sie liest GitHub und sendet nur
bei Fehlern Trigger. Der optionale PagerDuty-Triggeradapter allein erfüllt das
Resolve-Gate nicht. Vor Versand muss die konkrete Kanalbindung geprüft und
genehmigt sein. Der lokale ACK-Audithelper authentifiziert keine Person.

Der Workflow [.github/workflows/wal-independent-watchdog.yml](../../.github/workflows/wal-independent-watchdog.yml) und seine Schedule bleiben unverändert. Der Core-Test verwendet ausschließlich synthetic scope und Loopback. Kein echter externer Request, Production-Zugriff, Kundeninhalt, Hardware, IAM, Bucket-Policy, ContractUserId oder Staging-Recovery.
