# Operative Notification-Architektur – Entwurf

[Paket und Status](README.md) · [Freigaben](APPROVALS-AND-GATES.md)

## Audit auf akzeptiertem Master

| Baustein                                                                  | Tatsächliches Verhalten                                                                                                                  | Grenze für operative Evidence                                                                                              |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| [Watchdog-Workflow](../../.github/workflows/wal-independent-watchdog.yml) | Eigener GitHub-Schedule; Quelle ist Metadatenalter des letzten manuellen WAL-Offsite-Runs; 900000 ms Altersgrenze                        | Unabhängig von App-Anfragen, aber weiterhin von GitHub abhängig; kein Live-WAL-Monitor                                     |
| [Watchdog](../../scripts/wal-watchdog.mjs)                                | `createNotification` akzeptiert nur `environment=synthetic`; definierte Klassifikationen, ID-Format, redigierter Kontext bis 240 Zeichen | Regex-Redaktion ist kein vollständiger Beweis gegen beliebige sensible Freitexte                                           |
| Versand                                                                   | Workflow überschreibt die Zieladresse mit `http://127.0.0.1:<port>/alerts`; einmaliger POST, Standardtimeout 3000 ms                     | Keine externe Zustellung, kein dauerhafter Retry-/Deduplizierungszustand                                                   |
| Quittung                                                                  | Erwartet JSON mit `accepted=true`, passender `correlationId` und parsebarem `receivedAt`                                                 | Providerantworten sind nicht automatisch kompatibel; HTTP-Erfolg ist nicht Operator-Empfang                                |
| [Synthetischer Receiver](../../scripts/synthetic-webhook-receiver.mjs)    | Separater lokaler Prozess, schreibt Empfangsdatei                                                                                        | Loopback darf niemals als operativer externer Receipt gelten                                                               |
| [ACK-Kommando](../../scripts/wal-alert-ack.mjs)                           | Prüft Incident im lokalen Audit, schreibt ACK mit übergebenem Actor; keine Health-Mutation                                               | Actor-String allein authentifiziert keinen externen Menschen; bisherige echte menschliche Drill-Evidence bleibt akzeptiert |
| Audit                                                                     | Lokale JSONL-Datei und Workflow-Artefakt, 30 Tage Retention                                                                              | Append-only-Schreibweise ist kein manipulationssicherer externer Auditdienst                                               |
| [Mailadapter](../../src/server/mail.ts)                                   | Local füllt RAM-Outbox; andere Provider liefern `accepted:false`                                                                         | SMTP/API-Konfigurationsnamen belegen weder Adapter noch Anbieterfreigabe                                                   |

Die Prüfung von Code und Betriebsdokumentation hat keine genehmigte externe
Route für diesen Drill ergeben. Nicht geprüfte Accounts oder Secret-Stores
werden weder als verfügbar noch als nicht existent behauptet. Es wurden keine
Credentials gelesen. Master enthält nicht automatisch sämtliche separat
getesteten WAL-/Startup-Implementierungen; Kandidatenabgleich ist ein späteres
Deployment-Gate, keine Rücknahme der technischen Abnahme.

## Empfohlener separater Pfad

Empfehlung: den bereits vom Betreiber genehmigten On-call-Dienst nutzen, sofern
er den Receipt-/ACK-Vertrag erfüllt. Falls noch keiner genehmigt ist, ist ein
dedizierter Non-Production-Service eines Incident-/On-call-Anbieters die
bevorzugte Option; PagerDuty Events API v2 ist ein zu genehmigender Kandidat,
kein vorhandener oder gebuchter Dienst.

```mermaid
flowchart LR
  F[Isolierter Non-Production-Heartbeat] --> O[Separater lesender Observer]
  O --> A[Separater Provider-Adapter und Audit]
  A --> P[Genehmigter externer On-call-Provider]
  P --> H[Realer Operator-Kanal]
  P --> E[Externe Zustell- und Incident-Evidence]
  H --> K[Authentifizierte menschliche ACK]
  K --> E
  O --> T[Technischer Health-Zustand]
  R[Genehmigte Reparatur des Heartbeats] --> F
```

Observer und Adapter sind getrennt vom zu störenden Heartbeat-Prozess; das
Anhalten des Heartbeats darf den Observer nicht beenden. Für die erste Übung
genügt ein freigegebener separater Non-Production-Runner. Wenn GitHub Actions
verwendet wird, ist GitHub-Ausfall explizit außerhalb dieses Drills; alternativ
kann der Betreiber eine eigene genehmigte Monitoring-Ausführung bereitstellen.
Kein neuer Account, Runner oder Scheduler wird durch dieses Paket provisioniert.
Der existierende akzeptierte Watchdog bleibt unverändert.

## Optionen und tatsächliche Aussagekraft

| Option                                            | Geprüfte Providerfunktion                                                        | Zusätzlich für unsere Abnahme nötig                                                                                                                                                |
| ------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dedizierter On-call-Service, Kandidat PagerDuty   | Asynchrone Alert-Ingestion; Incident-Verarbeitung; Folgeaktionen für ACK/Resolve | Konkreten Plan und Service prüfen; Incident-/Notification-Logs, echte menschliche Identität, Receivernachweis und Eskalationsplan freigeben; Ingestion-Antwort allein genügt nicht |
| Genehmigter Slack-Kanal mit eigener App           | Incoming Webhook postet Nachricht; Erfolg meist HTTP 200 mit `ok`                | Separater Nachrichtennachweis mit ID/Zeit sowie authentifizierte Interaktion oder auditiertes Operatorprotokoll; Webhook allein deckt On-call/Seen/ACK nicht ab                    |
| Genehmigter SMS-/Messaging-Kanal, Kandidat Twilio | Status-Callbacks für Zustellstatus; Read-Status nur bei unterstützten Kanälen    | Providerstatus von tatsächlichem Sehen trennen; Rückantwort/ACK sicher der Person und Incident-ID zuordnen; eigene Eskalation und Empfängerfreigabe                                |

Primärquellen, geprüft am 12.11.2026:
[PagerDuty Events API v2](https://docs.pagerduty.com/developer/events-api-v2-overview),
[Slack Incoming Webhooks](https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/),
[Twilio Status-Callbacks](https://www.twilio.com/docs/messaging/guides/outbound-message-status-in-status-callbacks).
Die Empfehlung ist eine Architekturentscheidung zur Freigabe, keine Aussage
über vorhandene Lizenzen, Region, Tarif, Retention oder garantierte Zustellung.

## Integrationsvertrag für spätere Implementierung

- Eingang: versioniertes Envelope mit `incidentId=correlationId`,
  `classification=STALE_PIPELINE`, `environment=non-production-drill`,
  `occurredAtUtc`, `detectedAtUtc`, `sourceId` und strukturiertem Kontext
  `lastHeartbeatAtUtc`, `observedAgeMs`, `thresholdMs`, `runbookId`.
  Nur vorab genehmigte, generierte Source-IDs; keine Tenant-/Kundenkennungen.
- Alle IDs bleiben end-to-end erhalten. Ein Incident erhält eine eindeutige
  Drill-ID plus Episode; Wiederholungen derselben Episode verwenden denselben
  Deduplizierungsschlüssel. Provider-IDs werden zusätzlich gespeichert, ersetzen
  aber nicht die Korrelation.
- Ein separater Adapter validiert das vollständige Envelope, lehnt unbekannte
  Felder ab und erstellt daraus Providerpayloads. Keine ungeprüften Logs,
  Freitexte, URLs, Stacktraces, Kundendaten, Tokens oder Secrets. `environment`
  wird serverseitig festgelegt, nicht von frei übergebenen Requests übernommen.
- HTTPS, geprüftes Ziel aus einer Betreiber-Allowlist, keine Credentials in URLs,
  keine ungeprüften Redirects. Der genehmigte Authentisierungstyp wird über einen
  isolierten Secret-Scope eingebunden; Evidence speichert ausschließlich eine
  nicht geheime Credential-Referenz. Keine Wiederverwendung von User-Cookies
  oder IONOS-Backup-Credentials.
- Dispatch wird vor dem Netzwerkversuch auditiert. Provider-Annahme speichert
  `providerAcceptedAtUtc`, Request-/Message-ID und Ergebnis. Sie setzt weder
  `externalReceivedAtUtc` noch `operatorSeenAtUtc` oder `humanAcknowledgedAtUtc`.
- Ein nachgelagerter Provider-/Kanalnachweis bestätigt den vereinbarten
  Empfangspunkt. Signaturgeprüfte Callbacks oder authentifizierter Readback
  mit Replay-/Deduplizierungsprüfung sind nötig. Fehlt geeignete Provider-
  Evidence, ist ein vorab genehmigter unabhängiger Kanalnachweis erforderlich;
  dessen manuelle Herkunft und Zeitunsicherheit bleiben sichtbar.
- Vorschlag: 10 s Requesttimeout; maximal drei Versuche mit 5/15 s Backoff,
  identischem Deduplizierungsschlüssel und dokumentiertem `Retry-After`.
  Keine Retries nach Fensterende; Timeout mit unbekanntem Ergebnis zuerst über
  Provider-ID/Readback abgleichen. 4xx-Konfigurationsfehler stoppen; 429/5xx
  nur begrenzt wiederholen. Jeder Versuch bleibt erhalten, keine Erfolgswahl
  unter Ausschluss vorheriger Fehlversuche.
- Ein fehlender Receipt endet als `DELIVERY_UNCONFIRMED`, eine definitive
  Ablehnung als `DELIVERY_FAILED`; keine automatische Umdeutung in Zustellung.
  Der Beobachter stoppt bei Ablauf des vereinbarten Zeitbudgets die Übung und
  verwendet nur den separat genehmigten Abbruchkontakt.
- ACK: authentifizierte Provideraktion eines genehmigten Operators oder
  ausdrücklich genehmigte manuelle, gegengezeichnete Erfassung. Keine
  automatische ACK per Events API im Human-Drill. Actor-ID und Beleg getrennt
  von Kontaktadresse/Telefonnummer halten.
- Technische Health ist ausschließlich Ergebnis einer frischen Beobachtung.
  ACK, Provider-Resolve oder Auditabschluss dürfen Health nicht verändern.
  Resolve erst nach unabhängig bestätigter Reparatur; automatische Provider-
  Auflösung vor diesem Nachweis für den Drill deaktivieren oder ausschließen.

## Implementierungsvorbereitung ohne Ausführung

Nach Providerentscheidung: konkrete Feldabbildung und Receipt-Semantik reviewen;
separaten Observer/Adapter mit persistentem Attempt-/Dedupe-Audit implementieren;
Offline-Vertragstests für sichere Payloads, falsche Korrelation, Replay,
verlorene Quittungen, 429/5xx, Timeouts, ACK ohne Identität und ACK-ohne-Health-
Änderung bestehen lassen. Danach erst genehmigter Non-Production-Integrationstest.
Kein bloßes Umstellen der bestehenden Loopback-URL: Environment-Guard,
Authentisierung, Providerformat und Quittung passen heute nicht zu diesem Vertrag.
