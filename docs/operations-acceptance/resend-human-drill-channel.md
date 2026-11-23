# Resend Human-On-Call-Transport

RESEND HUMAN-DRILL TRANSPORT: LOCALLY VALIDATED

HUMAN EXTERNAL NOTIFICATION / ON-CALL: PENDING REAL HUMAN DRILL

Der [Resend-Provider](../../scripts/oncall-resend-provider.mjs) implementiert dasselbe Trigger-/Receipt-/Eskalations-/Resolve-/Evidence-Interface wie der SMTP-Provider. Runner und RunStore akzeptieren beide Provider explizit; SMTP-Konfiguration, Transport und bestehende Receipts bleiben unveraendert. API-Annahme ist weder Zustellnachweis noch Human ACK. Ein echter Account, gueltiger API-Key und verifizierte Absenderdomain wurden nicht vorausgesetzt oder geprueft. Es wurde keine externe Resend-API angesprochen und keine externe E-Mail versendet.

## Konfiguration und Preflight

| Variable                | Vorgabe                                                                                  |
| ----------------------- | ---------------------------------------------------------------------------------------- |
| `ONCALL_EMAIL_PROVIDER` | Exakt `resend`                                                                           |
| `ONCALL_RESEND_API_KEY` | Ausschliesslich geschuetzt injizieren; niemals in Git, Logs, CLI-Argumente oder Evidence |
| `ONCALL_EMAIL_FROM`     | Exakt `alerts@alerts.meterwerk.store`                                                    |
| `ONCALL_EMAIL_PRIMARY`  | Exakt `mahsa.serajian02@gmail.com`                                                       |
| `ONCALL_EMAIL_BACKUP`   | Exakt `mahsa.serajian@fesch-elektrotechnik.de`                                           |
| `ONCALL_EMAIL_SEND`     | `false`; nur ein spaeter ausdruecklich genehmigter Live-Lauf darf `true` verwenden       |

`pnpm drill:oncall:email:resend:preflight` prueft ausschliesslich Konfigurationssyntax und Adress-Allowlist. Kein Transport wird erstellt, kein DNS und kein HTTP-Request ausgefuehrt. Optionen wie `--send` oder `--connect` werden abgelehnt. Erfolg bestaetigt weder Gueltigkeit/Berechtigungen des API-Keys noch Domain-Verifikation, persistierte Freigabe oder Human-Drill-Abnahme. Fehler geben keine Variablenwerte aus. Die Konfiguration wird nicht aus einer Secret-Datei automatisch nachgeladen und nicht veraendert.

## Versandgates

`createResendEmailProvider({store, env, now})` wird explizit an `OnCallDrill` gebunden. Der bestehende Standard-CLI bleibt lokal; es gibt keinen neuen CLI-Versandbefehl. `DRY_RUN` nutzt weiterhin den lokalen Capture-Provider. Resend verweigert Versand in DRY_RUN auch bei gesetztem Key.

Vor Reservierung und unmittelbar vor dem Request werden Konfiguration und Zustand aus dem gesperrten RunStore geprueft:

- LIVE_DRILL, Environment `drill`, Provider `resend`, aktiver und fehlerfreier Run, passende Drill-/Run-/Correlation-ID und Runner-Phase.
- Syntaktisch gueltiger Key, bestaetigter Absender/Primary/Backup, kein CC/BCC, keine Payload-Adress-, Envelope- oder Header-Overrides; exakt `ONCALL_EMAIL_SEND=true`.
- Persistierte `live_approval`: `send_approved`, `provider_confirmed`, Freigabereferenz, `provider_binding`, Adressbindung und bestaetigtes Zeitfenster. `resendBinding` bindet Provider, festes HTTPS-Ziel und Adressen, niemals den Key oder dessen Hash.
- Das freigegebene Zeitfenster muss exakt dem zugeordneten versionierten Plan entsprechen (`EMAIL_PLAN` oder die unten beschriebene einzelne Run-Bindung); Start inklusive, Ende exklusiv. Der vorhandene Plan vom 16.11.2026 ist abgelaufen und wird nicht automatisch erneuert. Ein spaeterer echter Drill braucht einen neu freigegebenen Plan samt dazu passender persistierter Freigabe.
- Trigger und Resolve brauchen den persistierten Dispatch-Intent mit passendem Payload-Hash. Eskalation ist nur nach Trigger, waehrend HUMAN_ACK und nach der Fuenf-Minuten-Frist ohne rechtzeitigen Primary ACK erlaubt.

Die technische Key-Gueltigkeit kann offline nicht bestaetigt werden; beim spaeter freigegebenen Request bleibt Resend dafuer massgeblich. 401/403 werden als AUTH_FAILED erfasst. Ein Preflight-Erfolg ist keine Versandfreigabe.

## Transport, Evidence und Resume

Der [Transport](../../scripts/oncall-resend-transport.mjs) nutzt direkt `POST https://api.resend.com/emails` mit Bearer-Authentifizierung, Textinhalt und `Idempotency-Key`. Vertrag: [offizielle Resend-Send-Email-Dokumentation](https://resend.com/docs/api-reference/emails/send-email). Kein SDK und damit keine SDK-Retries. Keine Redirects oder per Environment konfigurierbaren Endpoints. Nur Tests injizieren eine Request-Funktion, die einen Mock oder HTTP-Server auf `127.0.0.1` anspricht. Der unveraenderte Netzwerk-Guard blockiert externe Ziele und DNS.

Trigger und Resolve verwenden denselben Correlation-Key, Eskalation ebenfalls. Je Aktion gibt es einen eigenen deterministischen Idempotency-Key. Vor Netzwerkzugriff wird exklusiv `resend/<aktion>/intent.json` reserviert; danach wird ein versiegeltes `result.json` atomar geschrieben. Jede Aktion hat hoechstens einen Versuch, auch nach Ablehnung oder Prozessneustart. Die lokale Reservierung verhindert Wiederholung unabhaengig von Resends zeitlich begrenzter Idempotenz.

`email.transportEvents` enthaelt Provider, Aktion, Drill-/Correlation-ID, Empfaenger, Versuch-/API-Annahmezeitpunkt, Payload-Hash, Idempotency-Key, `provider_message_id`, `http_status`, `api_result`, `transport_result` und `ambiguity_state`. Als Provider-ID wird ausschliesslich eine UUID aus einer erfolgreichen 200/201-Antwort akzeptiert. Antworttexte, API-Keys, Authorization-Header, Fehlerobjekte und Response-Header werden nie persistiert oder geloggt. Antwortgroesse maximal 4096 Bytes. Die bestehende Spalte `server_accept_timestamp` bedeutet fuer Resend API-Annahme, nicht Postfachzustellung. Receipts tragen `resend_api_acceptance` / `RESEND_API_ACCEPTANCE`.

| Ergebnis                                                                                     | Behandlung                                                     |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| HTTP 200/201 mit gueltiger ID                                                                | RESEND_ACCEPTED; persistierte lokale Receipt ist wieder lesbar |
| HTTP 401/403                                                                                 | AUTH_FAILED; kein Retry                                        |
| HTTP 429                                                                                     | RATE_LIMITED; kein Retry und kein automatisches Retry-After    |
| Eindeutige 400/404/405/413/422                                                               | API_REJECTED; kein Retry                                       |
| HTTP 5xx                                                                                     | API_SERVER_ERROR; OPERATOR_REVIEW_REQUIRED                     |
| Timeout, Verbindungsabbruch nach Requestbeginn, sonstige Antwort oder fehlende/ungueltige ID | Versandstatus unklar; OPERATOR_REVIEW_REQUIRED                 |
| Freigabe vor Request widerrufen                                                              | GATE_REVOKED; kein Request                                     |

Ein Intent ohne Ergebnis nach Absturz ist unklar und sperrt weitere Versandaktionen. Eine bereits dauerhaft gespeicherte Annahme kann der Runner nach Absturz vor seinem Checkpoint ohne neuen Request rekonstruieren. Resume liest nur lokale Receipts; es fragt keinen externen API-Status ab. Human ACK wird niemals aus API-Erfolg erzeugt. Der externe Abnahmestatus bleibt unveraendert PENDING REAL HUMAN DRILL.

## Lokale Validierung

`pnpm drill:resend:validate` startet die Tests mit dem Offline-Netzwerk-Guard. Die Tests verwenden ausschliesslich einen erkennbaren synthetischen Nicht-Key, Request-Mocks und einen lokalen Fake-Endpoint. LIVE_DRILL-Gates werden nur in temporaeren Test-RunStores mit injizierter historischer Uhr und synthetischer Freigabe geprueft; dies ist keine reale Freigabe oder Human-Evidence. Testdateien werden anschliessend entfernt.

Abgedeckt: fehlender/ungueltiger Key und Provider, Absender/Empfaenger, fehlende Freigabe, Send-Switch, Zeitfenster, HTTP-Fehler, Timeout/Abort, unklarer Status, Secret-Redaction, kein Retry, Duplikate/Konkurrenz, Crash/Resume, Provider-ID/API-Ergebnis, Trigger-/Resolve-Korrelation sowie Preflight ohne Netz und unveraenderte externe Netzsperre. SMTP- und bestehende Drill-Regressionen laufen zusaetzlich. Keine Account-Erstellung, Secrets, produktive Konfigurationsaenderung, Push oder Deployment gehoeren zu dieser Vorbereitung.

Validierungsnachweis: 42 Resend-Tests und 139 bestehende SMTP-/Drill-/Resume-/Capture-Tests bestanden unter dem unveraenderten Netzwerk-Guard. 566 allgemeine Test-Assertions bestanden; ein Windows-EPERM bei der temporaeren Datenbankbereinigung wurde durch einen erfolgreichen isolierten Wiederholungslauf bestaetigt. Prisma-Generierung, TypeScript, ESLint, Build, Prettier fuer geaenderte Dateien, Dokumentationslinks/-validierung und Secret-Scan bestanden (0 Findings). Generierung und Build verwendeten ausschliesslich einen lokalen Codegen-DATABASE_URL-Platzhalter, keine echte Datenbankkonfiguration. Die separate `test:integration`-Kette bleibt ohne lokale Demo-Konfiguration durch ihre Schutzpruefung blockiert. Kein Seed und keine Aenderung bestehender Datenbanken oder Secret-Dateien.

## Absenderwechsel, lokale Validierung 20.11.2026

Der genehmigte Absender ist `alerts@alerts.meterwerk.store`; Primary und Backup bleiben unveraendert. Laut Betreiber ist die Subdomain in Resend fuer DKIM, SPF und MX/Return-Path verifiziert; diese Aufgabe hat das nicht extern abgefragt. Capture, SMTP und Resend leiten `backup_independent` aus den tatsaechlichen Adressen ab (aktuell `true`). Alte adressgebundene Freigaben werden dadurch nicht weiterverwendet. Das historische Fenster vom 16.11.2026 bleibt abgelaufen; kein neues Live-Zeitfenster und keine aktuelle Versandfreigabe wurden erzeugt.

183 Resend-/SMTP-/Drill-/Resume-/Evidence-Tests bestanden mit dem Offline-Netzwerk-Guard, einschliesslich Ablehnung des alten Absenders und des abgelaufenen Fensters. Der bestehende Resend-Preflight bestand mit geschuetzt geladenen Environment-Werten und zusaetzlichem Netzwerk-Guard: Provider, Absender, Primary und Backup akzeptiert; `ONCALL_EMAIL_SEND=false` bestaetigt. Keine Secret-Werte wurden ausgegeben oder gespeichert. `RESEND CONFIGURATION: VALID; NO NETWORK; NO SEND`. `NO EMAIL SENT`. Dies bestaetigt keine API-Key-Berechtigungen und keine reale Zustellung.

Weitere Pruefungen: 566 allgemeine Tests bestanden nach Wiederholung ausserhalb der Windows-Sandbox (erster Lauf: `uv_os_get_passwd`/ENOMEM und CLI-Timeout). Prisma-Generierung, TypeScript, ESLint, Produktionsbuild, Prettier fuer alle geaenderten Dateien, Dokumentationslinks/-validierung, Secret Scan (0 Findings) sowie Syntax-/Whitespace-Pruefung bestanden. Codegen und Build verwendeten nur eine lokale Platzhalter-Datenbank-URL. Die separate Integrationskette bleibt ohne freigegebene lokale Demo-Datenbank durch ihre Schutzpruefung blockiert. Kein Seed, keine Migration, keine Aenderung der geschuetzten Environment-Datei, kein Push oder Deployment.

## Einzeln vorbereiteter Drill 23.11.2026

Der [neue Einzelplan](RESEND-DRILL-20261123.md) bindet ausschliesslich eine konkrete Run-/Correlation-ID an 09:00?09:30 UTC. Fuer diese Bindung gilt das separate versionierte Fenster statt des historischen EMAIL_PLAN-Fensters; andere Runs bleiben davon ausgeschlossen. Der Send-Schalter bleibt `false`. Die Vorbereitung ist kein Versandnachweis. Der Runner unterstuetzt nun auch den unten beschriebenen Backup-ACK-Abschluss.

## Backup-ACK nach Eskalation

Nach Ablauf der Primary-ACK-Frist und genau einer erfolgreich angenommenen Eskalation kann `runner.humanAck(...)` einen real belegten Backup-ACK akzeptieren. Erforderlich sind `kind: human_ack`, `actorRef: backup-recipient`, `recipient` gleich dem genehmigten Backup, `identityConfirmed: true`, exakte `runId` und `correlationKey`, `receiptConfirmed: true`, echte UTC-Werte fuer `receiptAtUtc` und `acknowledgedAtUtc` sowie eine konkrete `evidenceRef`. Empfang und ACK muessen nach der Eskalationsannahme liegen. Das Primary-ACK bleibt bevorzugter Normalpfad und benoetigt weiterhin einen rechtzeitigen, identitaetsbestaetigten Nachweis. Kein automatisches Backup-ACK, kein synthetisches Live-ACK und keine Umdeutung eines spaeten Primary-ACK.

Neue Top-Level-Evidence-Felder: `ack_actor`, `ack_recipient`, `ack_path` (`primary_ack` oder `backup_ack_after_escalation`), `primary_ack_missing`, `backup_escalation_sent`, `backup_ack_timestamp` und `resolve_authorized_by_ack_path`. Sie bleiben vor einem Nachweis leer; Live-ACK setzt sie erst nach erfolgreicher Validierung. Ein Backup-ACK aktualisiert nicht `email.primary_ack_timestamp`. API-Annahme der Eskalation ist weiterhin kein Nachweis der Zustellung; dieser muss durch den bestaetigten Human-Empfang belegt werden. Widerspruechliche Pfade, Empfaenger, Identitaeten, Message-IDs oder Zeitpunkte sperren Resolve, Resume bzw. Finalisierung. Synthetic Capture-/Loopback-Laeufe behalten `synthetic=true` und `synthetic_human_ack`; Live-Pfadtests verwenden ausschliesslich als synthetic gekennzeichnete temporaere Fixtures und Mock-Requests.

Die unveraenderten Live-Gates pruefen weiter Send-Schalter, explizite Run-/Adress-/Zeitfensterfreigabe und persistierte Dispatch-Intents. Keine zweite Trigger-, Eskalations- oder Resolve-Nachricht. Wiederaufnahme nach Eskalation und nach Backup-ACK liest nur lokale Nachweise; sie sendet nicht automatisch erneut.

## Operational Finding vom 23.11.2026: verspaeteter Primary ACK

Run: `resend-20261123-9533d9f7-6721-408b-8a42-009b5e57bfee`.
Correlation-ID: `drill:ab224de3-39f5-486e-8689-15545bb4b8b6`.

Laut realem Operator-Bericht nahm Resend den Trigger erfolgreich an und die
Primary-Mail wurde tatsaechlich empfangen. Der Primary ACK erfolgte erst nach der
Fuenf-Minuten-Frist. `ack-primary` lehnte ihn mit `HUMAN_ACK_INVALID` ab,
terminalisierte den Run dabei aber faelschlich als `ABORTED / FAIL`. Die danach
notwendige Eskalation wurde durch `RUN_TERMINAL` blockiert. API-Annahme und
berichteter Postfachempfang sind getrennte Nachweise; ein gueltiger Human ACK oder
eine erfolgreiche operative Gesamtabnahme folgt daraus nicht.

Die bestehende reale Run-Evidence bleibt unveraendert `ABORTED / FAIL`. Kein Reset,
keine Reparatur historischer Checkpoints und kein nachtraegliches PASS. Dieses
Finding wird vor dem naechsten realen Drill durch die lokale Korrektur und die
Offline-Regression behoben; ein weiterer realer Drill bleibt separat erforderlich.

Der Runner prueft korrigierbare ACK-Eingaben jetzt vor Beginn der schreibenden
Phase. Ein verspaeteter Primary ACK liefert `HUMAN_ACK_LATE` und einen erfolglosen
CLI-Exit, ohne ACK-Events oder ACK-Zeitstempel zu speichern. Der Run bleibt in
`HUMAN_ACK / ACTIVE`, mit `primary_ack=no`,
`escalation_provider_accepted=no` und `final_result=NOT_EXECUTED`.
Danach ist `pnpm drill:oncall:operator:escalate -- <run-id>` bei abgelaufener Frist
und erfuellten Versand-/Freigabe-Gates moeglich. Backup ACK, Resolve und Finalize
koennen anschliessend regulaer folgen. Das gilt fuer kuenftig aktive Runs, nicht fuer
den historischen abgebrochenen Run und nicht als neue Versandfreigabe.

Falscher ACK-Text, falsche manuelle Correlation-ID, nicht bestaetigte Identitaet,
leere oder ungueltige Eingaben bleiben korrigierbar. Der CLI kann beim Resume
weiterhin Resume-Metadaten und einen Checkpoint anhaengen; dies bestaetigt keinen
Human ACK. Nur bekannte Eingabefehler in der schreibfreien Validierung sind
recoverable. Fehler nach Beginn der Phase bleiben terminal; persistierte
Widersprueche, Tampering und Corruption bleiben fail closed. Unklare
Versandergebnisse und die vorhandenen Duplicate-Send-/Resolve-Sperren werden
nicht freigegeben. Es gibt keinen neuen Abort- oder Reset-Befehl.

Regressionen erzeugen ausschliesslich frische temporaere synthetische Runs und
injizieren einen Request-Mock. Sie kopieren keine operative Evidence mehr.
Die Prozessumgebung bleibt `ONCALL_EMAIL_SEND=false`; nur das isolierte
Mock-Konfigurationsobjekt setzt den Schalter zum Testen der Versand-Gates auf
`true`. Der Netzwerk-Guard blockiert externe Ziele. Keine externe API-Anfrage,
keine E-Mail, kein Push und kein Deployment fuer diese Korrektur.

Validierung der Korrektur: 303 Node-Tests und 566 allgemeine Tests in 55 Dateien
bestanden. Die Regression prueft Late Primary ACK -> Fehler -> ACTIVE ->
Eskalation -> Backup ACK -> Resolve -> Finalize sowie falschen Text, falsche
Correlation-ID, nicht bestaetigte Identitaet, leere Eingabe, Tampering und
Duplicate-Send-/Resolve-Schutz. TypeScript mit Prisma-Generierung, ESLint,
Prettier, Build, Dokumentationspruefungen, Syntax/Whitespace und Secret-Scan
(0 Findings) bestanden. Die allgemeine Suite lief mit einem Worker ausserhalb
der Windows-Sandbox, weil deren Benutzerabfrage mit ENOMEM scheiterte. Fuer
embedded-postgres wurde ausschliesslich der lokale Alias localhost vor dem
unveraenderten Netzwerk-Guard auf 127.0.0.1 festgelegt. Die separate
`test:integration`-Kette blieb durch die fehlende freigegebene Demo-Konfiguration
gesperrt; kein Demo-Seed wurde ausgefuehrt. Alle 21 vorhandenen Dateien des realen
Runs wurden per SHA-256 vor/nach der Arbeit unveraendert bestaetigt. Versiegelte
Checkpoints und Transport-Evidence sind vom Formatter ausgeschlossen.

## Run 3: Fensterablauf ohne gueltigen ACK

Run `resend-20261123-bfc8412a-73a2-4447-bd8d-f0a06efb1f7c` (Correlation
`drill:6adc15db-3b43-4c0e-a755-d97e92476216`) hatte einen von Resend
angenommenen Trigger; der Primary-Empfang wurde vom Operator manuell beobachtet.
Der ACK-Eingabeschritt persistierte keinen gueltigen ACK, und nach Ablauf des
genehmigten Fensters blockierte `escalate` korrekt mit `OUTSIDE_DRILL_WINDOW`.
Der Run blieb deshalb aktiv, obwohl keine weitere Sendung mehr zulaessig war.

`pnpm drill:oncall:operator:close-incomplete -- <run-id>` ist der separate,
nicht-sendende Abschlussweg fuer diesen begrenzten Zustand. Er verlangt ein
abgelaufenes genehmigtes Fenster, einen konsistenten aktiven Run in
`HUMAN_ACK / IDLE`, einen angenommenen Trigger, keinen persistierten ACK, keine
Eskalation, keinen Resolve und eine ausdrueckliche Operator-Bestaetigung des
manuell beobachteten Primary-Empfangs. Er sendet keine Nachricht, wiederholt
keine Aktion und erzeugt weder ACK noch Resolve. Erfolg fuehrt mit bestehender
Semantik zu `ABORTED / FAIL` und `WINDOW_EXPIRED_INCOMPLETE`, niemals zu PASS.

Der neue unveraenderliche Checkpoint und Audit-Eintrag halten Trigger-Annahme,
manuell bestaetigten Primary-Empfang, fehlenden ACK, fehlende Eskalation,
fehlenden Backup ACK und Resolve, Fensterablauf, Abschlussgrund sowie den
Ausschluss weiterer Sendungen und eines erfolgreichen Drill-Nachweises fest.
Die historischen Runs bleiben unveraendert; jeder sendende Operator-Befehl bleibt nach
Fensterende bzw. nach dem Abschluss gesperrt. Tampering und inkonsistente
Evidence blockieren auch den Close-Befehl fail closed.

Die ACK-Eingabe benennt Empfangszeitpunkt der Trigger-Mail und Human-ACK-Zeitpunkt
getrennt, mit UTC-/ISO-8601-Beispielen. Die Evidence-Referenz hat ein eigenes,
eindeutiges Feld; Operatoren sollen keine Referenz als Zeitstempel eingeben.

Der Close-Pfad wurde am 23.11.2026 nach expliziter Operator-Bestaetigung auf
Run 3 ausgefuehrt. Der Run steht jetzt `HUMAN_ACK / IDLE / ABORTED`, Ergebnis
`FAIL`, Fehlergrund `WINDOW_EXPIRED_INCOMPLETE`; er ist kein erfolgreicher
Drill-Nachweis. Es wurde ein neuer Checkpoint angelegt und der
`DRILL_INCOMPLETE_CLOSED`-Audit-Eintrag append-only angehaengt. Alle 20 zuvor
vorhandenen Dateien ausser dem Audit blieben SHA-256-identisch; der bisherige
Audit-Prefix stimmt mit dem Hash im vorherigen Checkpoint ueberein.
