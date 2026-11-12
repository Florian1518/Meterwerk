# Externer Notification- und Human-On-call-Drill

Aktueller Status und einzige externe Restpunktliste: [Gesamtbewertung](ASSESSMENT.md). Nachweisklassifizierung: [Evidence Index](EVIDENCE-INDEX.md).

[Paket](README.md) · [Gates](APPROVALS-AND-GATES.md) · [Evidence](EVIDENCE-SCHEMA.md)

Verbindliche Ausführungsdetails: [Operator-Ausführungskarte](HUMAN-ON-CALL-EXECUTION.md)
mit GO/NO-GO, TEST-Nachrichten, Trigger/Receipt/ACK/Diagnose, verpflichtendem
Resolve, Eskalation und Fehlerfällen. Die [versionierte Evidence-Ergänzung](HUMAN-ON-CALL-EVIDENCE.md)
erfasst Resolve, Incidentzuordnung und alle externen Attempts zusätzlich zur
unveränderten Basisvorlage v1. Der Ablauf ist vorbereitet; konkrete Kanalanbindung
und Versandfreigabe fehlen, Ausführung bleibt NOT_EXECUTED/BLOCKED.

**Core Alerting / provider-neutral delivery: PASSED** im automatisierten synthetischen HTTP-Receiver-Test. **Repräsentativer menschlicher External Notification / On-call Drill: PENDING.** Der Core-Test ist kein Nachweis für einen externen Dienst, Mobilgeräte oder eine reale Bereitschaftsperson. Ein PagerDuty-Account ist keine Voraussetzung; für einen späteren menschlichen Drill ist irgendein separat freigegebener externer Kanal nötig. Kein Versandauftrag durch dieses Dokument.

## Bereits automatisiert geprüfter Core-Ablauf

`tests/wal-watchdog.test.mjs` injiziert isolierte Fehler, klassifiziert sie über den vorhandenen Watchdog-Pfad und erzeugt die providerneutrale synthetische Payload. Trigger werden an den lokalen [synthetic webhook receiver](../../scripts/synthetic-webhook-receiver.mjs) gesendet. Nach bestätigter Erholung wird ein Resolve mit demselben Incident-/Dedup-Key gesendet. Der Test prüft Receiver-Receipt, UTC, Klassifikation, Severity/Priority, stabilen Schlüssel, Payload-Safety und Fehler-Audit. Er prüft außerdem HTTP-Fehler, Timeout und den aktuellen Einmalversuch ohne automatischen Retry.

Die synthetische Severity/Priority-Konvention lautet Trigger `critical/high`, Resolve `info/normal`; dies ist nur der interne Testvertrag, kein Provider- oder SLA-Versprechen. ACK ist von Resolve und Health getrennt. ACK darf Health nicht löschen; Health wird erst nach Reparatur und frischer erfolgreicher Beobachtung healthy.

## Separater menschlicher Drill (providerneutral)

Initialer Incident: **STALE_PIPELINE**. Nur dedizierter Non-Production-Heartbeat, synthetische Daten und genehmigter separater Observer. Production, Hardware, Kunden-, IAM-, IONOS- und Staging-Zugriff bleiben ausgeschlossen.

1. Lead friert Test-Heartbeat, Incident-ID, Code/Plan-SHA, Environment, Quelle, erlaubte Payload, externen Kanal, Operator/Backup, Reviewer, Zeitfenster und Abbruchkontakt ein. Der Kanal muss vorab freigegeben sein; er kann PagerDuty optional sein.
2. Observer bestätigt healthy und Clock-/Zeitmessung. Er läuft unabhängig von der injizierten Fehlerquelle. Observerausfall macht den Run ungültig.
3. Lead injiziert genau einen `STALE_PIPELINE`-Fehler und erfasst `incidentInjectedAtUtc`. Der bestehende Watchdog-Schedule wird nicht geändert.
4. Unabhängiger Observer erfasst `firstObservableFailureAtUtc`, `detectedAtUtc` und technischen FAILED-Zustand. Abgeleitete und direkt beobachtete Zeitpunkte bleiben unterscheidbar.
5. Das vorhandene providerneutrale HTTP-Envelope wird an den freigegebenen externen Adapter/Channel geleitet. Dispatchversuch, Transportstatus und Anbieterannahme getrennt erfassen. Externen Empfang und Incident-ID/-Zeit nur aus verifizierbarem Kanalbeleg erfassen; HTTP 2xx oder lokaler Receiver-Receipt ist dafür kein Ersatz.
6. Reale benannte Person erfasst `operatorSeenAtUtc`, `humanAcknowledgedAtUtc`, authentifizierte Actor-Referenz und ACK-Beleg. Kein automatischer ACK. Direkt danach technischen FAILED-Zustand erneut belegen.
7. Operator dokumentiert Diagnose und startet erst danach genehmigte Reparatur (`recoveryActionStartedAtUtc`). Keine Health-Flag-Manipulation.
8. Unabhängiger Observer bestätigt zwei frische erfolgreiche Beobachtungen; zweite Zeit ist `healthyAgainAtUtc`. Erst danach wird für diesen Drill verpflichtend ein genehmigtes externes Resolve mit demselben Key gesendet. Externer Receipt, menschliche Resolve-Bestätigung und genau derselbe Incident/Thread ohne zweiten Vorgang müssen belegt sein. Resolve/ACK ändern keine technische Health.
9. Lead erfasst `incidentClosedAtUtc` nach Resolve, genehmigter Nachbeobachtung und unabhängigem Review. Reviewer prüft alle Events, Fehler/Attempts, Zeitquellen, Health-Trennung und Findings. Originale Evidence bleibt append-only erhalten.

## Zeitpunkte und Metriken

Pflichtzeitpunkte: incident injection, first observable failure, detection, dispatch, externer Receipt, Operator Seen, ACK, Recovery Start, Healthy, Closure. Zusätzlich Diagnose, Providerannahme, Fehler-/Retryattempts und Zeitunsicherheit erfassen. Nicht vorhandene oder nicht belegte Zeitpunkte bleiben null; keine Rekonstruktion aus späteren Ereignissen.

Aus den UTC-Ereigniszeiten berechnen:

- incident → detection
- detection → externer Receipt
- Receipt → human acknowledgement
- incident → acknowledgement
- acknowledgement → recovery start
- recovery start → healthy
- incident → healthy

RPO/RTO sind separate Drills und folgen [dem Messplan](RPO-RTO-PLAN.md). Ein Heartbeat-Heal ist kein Meterwerk-Service-RTO. Menschlicher Alert Response bleibt bis zu einem echten freigegebenen externen Kanal- und Operatorlauf pending.
