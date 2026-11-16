# E-Mail-Kanal für den Human-On-Call-Drill

Status: **EMAIL HUMAN-DRILL CHANNEL: LOCALLY VALIDATED** (ausschließlich lokale Capture-Tests).

**HUMAN EXTERNAL NOTIFICATION / ON-CALL: PENDING REAL HUMAN DRILL**

## Geplanter Drill, keine Versandfreigabe

| Feld        | Planung                                                                                                   |
| ----------- | --------------------------------------------------------------------------------------------------------- |
| Absender    | mahsa.serajian@fesch-elektrotechnik.de                                                                    |
| Primary     | Mahsa, mahsa.serajian02@gmail.com                                                                         |
| Backup      | Florian, mahsa.serajian@fesch-elektrotechnik.de                                                           |
| Zeitfenster | 16.11.2026, 10:00–10:30 Europe/Berlin; 09:00–09:30 UTC                                                    |
| ACK-Frist   | 5 Minuten ab Trigger-Transportannahme                                                                     |
| Eskalation  | 10:05 Europe/Berlin / 09:05 UTC bei Trigger um 10:00 und fehlendem rechtzeitig dokumentiertem Primary ACK |

Bekannte Einschränkung: `email_from == backup_recipient`. Der erste Drill kann damit funktional durchgeführt werden, aber der Backup-Kanal ist nicht mailbox-/provider-unabhängig. Die Zuordnung der Backup-Mailbox zu Florian muss vor dem echten Drill organisatorisch bestätigt werden.

## Architektur und lokale Ausführung

`scripts/oncall-email-provider.mjs` implementiert das bestehende Interface `trigger`, `getReceipt`, `resolve`, `getResolveReceipt`. Der Adapter rendert die vorbereiteten Trigger-, Eskalations- und Resolve-Nachrichten als Klartext. Drill-ID und Correlation-Key bleiben identisch. UTC und Europe/Berlin, TEST / DRILL, KEINE ECHTE STÖRUNG, Environment, Severity und erwartete Aktion stehen im Inhalt.

Der einzige Transport ist ein lokales Datei-Mail-Capture. Es gibt keinen SMTP-Client, keinen API-Aufruf, keinen DNS-Aufruf und keine injizierbare externe Sendefunktion. `DRY_RUN` ist der Standard. Auch vollständige Live-Parameter können keinen Versand aktivieren. Keine Zeitplanung, kein Hintergrundjob und kein Timer werden installiert.

Validierung aus dem Repository-Worktree:

```sh
pnpm drill:email:validate
```

Der Befehl lädt den bestehenden Netzwerk-Guard vor allen Tests. Externe TCP-, TLS-, DNS-, HTTP-/Fetch- und UDP-Pfade werden blockiert. Die E-Mail-Tests verwenden ausschließlich temporäre Dateien; bestehende HTTP-Drill-Tests ausschließlich 127.0.0.1. Negative Netzwerktests verwenden reservierte Testadressen und werden vor dem Verbindungsaufbau abgefangen.

## ACK, Eskalation und Recovery

Transportannahme erzeugt niemals einen Human ACK. Lokale Tests müssen `recordPrimaryAck` ausdrücklich mit `kind: synthetic_human_ack`, Primary-Adresse, Correlation-Key, UTC-Zeit und Evidence-Referenz aufrufen. Anschließend kann derselbe Nachweis mit `runner.humanAck` in die vorhandene Runner-Phasenfolge übernommen werden. Der Adapter prüft die Übereinstimmung. Ein späterer echter ACK erfordert einen separat freigegebenen, authentifizierten menschlichen Nachweisweg; synthetische ACKs dürfen dafür nicht verwendet werden.

`escalate()` ist eine explizite lokale Operation. Vor fünf Minuten wird sie abgelehnt, bei rechtzeitigem Primary ACK ist sie wirkungslos, sonst erzeugt sie genau ein Backup-Capture. Ein ACK genau an der Frist zählt als rechtzeitig, sofern er vor der Eskalationsprüfung dokumentiert ist. Ein später dokumentierter ACK zieht eine bereits erfasste Eskalation nicht zurück. Die bestehende Runner-Erfolgsfolge verlangt weiterhin einen rechtzeitigen ACK; eine Eskalations-Capture allein erklärt einen fehlgeschlagenen Human-Drill nicht zum Erfolg.

Der Capture-Ordner wird exklusiv einem Runner/Operator zugeordnet und darf nicht von parallelen Prozessen beschrieben werden. Unveränderliche, versiegelte Capture-Dateien enthalten Transport-Receipts. Wiederöffnung bindet Drill, Correlation-Key, Empfänger und Planung identisch. Vor/nach Trigger, Eskalation und Resolve werden diese Receipts wiederverwendet; erneuter Versand wird abgelehnt. Die bestehende RunStore-Recovery gleicht Trigger/Resolve anhand Payload-Hash und Receipt ab. Beschädigte Dateien bleiben Fehler und werden nicht automatisch ersetzt. Hashes erkennen Beschädigung, sind keine Signatur gegen einen lokalen Angreifer mit Schreibrecht.

## Evidence und Datenschutz

Die Runner-Evidence erhält ein `email`-Supplement; `emailEvidence()` liefert dieses auch für den separaten Eskalationspfad. Enthalten sind `email_from`, `primary_recipient`, `backup_recipient`, `provider_message_id`, `trigger_subject`, `trigger_send_timestamp`, `transport_result`, `primary_ack_timestamp`, `escalation_required`, `escalation_timestamp`, `escalation_message_id`, `resolve_message_id`, `resolve_timestamp`, `backup_independent`, `synthetic` und `real`.

`LOCAL_CAPTURE_ONLY` belegt ausschließlich lokale Speicherung, keine Mailboxzustellung. Receipt-Verifikation heißt `LOCAL_FILE_READBACK`. Vollständige Mailtexte verbleiben nur im temporären lokalen Capture für die Template-Prüfung, nicht im Evidence-Supplement. Testverzeichnisse werden anschließend gelöscht. Es werden keine Credentials gelesen oder gespeichert.

## Voraussetzungen für einen späteren echten Versand

Erforderlich sind eine neue explizite Live-Drill-Freigabe, geprüfte konkrete Provider-Anbindung, gültige Provider-Konfiguration, Absender und beide bestätigten Empfänger, bestätigtes gültiges Zeitfenster, ein expliziter Versand-Schalter und ein echter menschlicher ACK-Nachweisweg. Das geplante Zeitfenster ist keine Freigabe; nach Ablauf muss ein neues Fenster vereinbart werden.

Für die spätere Secret-Injection reserviert (keine Werte in Git, Dateien, Logs oder Evidence):

- `ONCALL_EMAIL_PROVIDER`, `ONCALL_EMAIL_ENDPOINT`: Provider-/Transportkonfiguration.
- `ONCALL_EMAIL_API_TOKEN`: API-Credential, alternativ `ONCALL_SMTP_USER` und `ONCALL_SMTP_PASSWORD`.
- `ONCALL_EMAIL_SEND`: expliziter Schalter, nur der exakte Wert `YES` erfüllt diese einzelne Vorbedingung.

`assertEmailLiveGate` prüft notwendige Vorbedingungen, endet aber weiterhin zwingend mit `LIVE_PROVIDER_NOT_IMPLEMENTED`. Es handelt sich um eine Vorbereitung, nicht um eine vollständige Validierung einer realen SMTP-/API-Konfiguration. Der bestehende Runner-Live-Guard bleibt zusätzlich aktiv. Kein echter Versand, Push, Deployment oder Production-/Staging-Eingriff gehört zu dieser Änderung.

## Lokaler Validierungsnachweis vom 16.11.2026

- Ausgangscommit: `d266d85650d32c9d48e50084a838835f8ff5f03d`, Branch `docs/phase-3-operational-acceptance-plan`.
- Node-Suite: 162/162 bestanden, einschließlich 10 E-Mail-Tests und bestehender Drill-/Resume-/Watchdog-/Recovery-Tests; ausgeführt mit `node --import ./scripts/oncall-network-guard.mjs --test tests/*.test.mjs`.
- DR-Regression: 17/17 bestanden in drei Testdateien; `NODE_OPTIONS=--import=./scripts/oncall-network-guard.mjs` für den Testprozess und seine Node-Kinder.
- TypeScript: Offline-Prisma-Codegenerierung und `tsc --noEmit` bestanden. Der reguläre `pnpm typecheck` benötigt eine hier bewusst nicht gesetzte `DATABASE_URL`; stattdessen wurde `pnpm db:generate:offline-test` verwendet.
- ESLint, Prettier für alle geänderten Dateien, Dokumentationsvalidierung, lokale Linkprüfung, Secret-Scan, JavaScript-Syntax und Git-Whitespace-Prüfung bestanden.
- Netzwerknachweis: Vier zusätzliche E-Mail-Negativproben (TCP, DNS, TLS, Fetch) erhöhen den Blockierzähler um genau vier, ohne den Verbindungszähler zu erhöhen. Bestehende Guard-Tests prüfen außerdem HTTP, HTTPS und UDP. E-Mail-Capture selbst benötigt keine Netzwerkverbindung. Dies ist ein Prozess-Guard, keine Aussage über eine hostweite Firewall.
- Kein externer SMTP-/Mailprovider-Aufruf, keine echte E-Mail, keine echten Credentials, kein Push, kein Deployment und keine Production-/Staging-Änderung.

Die Ergebnisse sind synthetische lokale Testnachweise. Sie bestätigen weder reale Mailzustellung noch einen echten Human ACK. Datenbankintegration und Applikations-Build wurden für diese isolierte Änderung an Operations-Skripten nicht erneut ausgeführt.
