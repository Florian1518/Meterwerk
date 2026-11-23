# Neuer Resend-Run: genehmigtes Fenster, noch nicht ausgeführt

## Historischer Run und Aufbewahrung

Der reale Run `resend-20261123-9533d9f7-6721-408b-8a42-009b5e57bfee`
mit Correlation `drill:ab224de3-39f5-486e-8689-15545bb4b8b6` bleibt
**ABORTED / FAIL und immutable**. Resend akzeptierte den realen Trigger;
laut Operator wurde die Primary-Mail real empfangen. Der Primary ACK kam nach
der Fuenf-Minuten-Frist. Der damalige Bug terminalisierte den Run beim abgewiesenen
ACK; die anschliessende Eskalation war wegen `RUN_TERMINAL` nicht mehr moeglich.
Der Fix erfolgte in Commit `61e0bb2a71903ce545e80d0bce01a584ca11ff1c`.
Es gibt keinen Reset, kein nachtraegliches PASS und keine Wiederverwendung der IDs.

Die bestehende [Evidence-Policy](EVIDENCE-SCHEMA.md) schreibt vor: Rohbelege im
genehmigten Store, in Git ausschliesslich bereinigte gepruefte Ableitungen.
Nach [A8](APPROVALS-AND-GATES.md) sind Store, Zugriffsrollen und Reviewer weiterhin
offen; mindestens 90 Tage sind das Retentionziel, keine bereits erfuellte
Archivierungszusage. Diese Arbeit definiert keine neue Policy und behauptet
keinen genehmigten externen oder WORM-Store.

Alle 21 Originaldateien bleiben unveraendert am bisherigen lokalen Ort
`docs/operations-acceptance/prepared-runs/<alter Run-ID>/`. Die vorbestehenden
uncommitteten Laufdaten werden nicht in Git aufgenommen. Zusaetzlich liegt eine
byteidentische Sicherung unter `.local/operational-evidence/<alter Run-ID>/`,
ausserhalb des Git-Verlaufs gemaess bestehender `.local/`-Ignore-Regel. Sie wurde
ohne Ueberschreiben vorhandener Dateien erstellt. Das
[bereinigte SHA-256-Verzeichnis](resend-failed-run-sha256.json) enthaelt nur
Run-/Correlation-Referenz, Ergebnis, Fix-Commit sowie relative Dateinamen,
Dateigroessen und Hashes; keine Adressen, Mailinhalte, Providerantworten oder
Secrets. Alle 21 Hashes stimmen mit dem Verzeichnis vor dem Fix und mit der
Sicherung ueberein. Hashgleichheit belegt keine externe Authentizitaetspruefung.
Der Repository-Secret-Scan umfasst die Originaldateien; die hashidentische
Sicherung enthaelt dieselben Bytes.

## Neue Vorbereitung

| Merkmal           | Wert                                                                                         |
| ----------------- | -------------------------------------------------------------------------------------------- |
| Run-ID / Drill-ID | `resend-20261123-6e190777-0b5b-4a2e-8d8e-d17d8de83fb6`                                       |
| Correlation-ID    | `drill:32903383-25b7-4d57-be8c-0cc22d515d5a`                                                 |
| Provider          | `resend`                                                                                     |
| Adressbindung     | Unveraenderte Sender-/Primary-/Backup-Konfiguration aus `EMAIL_PLAN`, wie im Benutzerauftrag |
| ACK-Frist         | 300000 ms / 5 Minuten ab Trigger-API-Annahme                                                 |
| Zustand           | `PREPARED / NOT_EXECUTED`; RunStore: `PRECHECK / IDLE / ACTIVE`                              |
| Versandfreigabe   | Zeitfenster gebunden; `ONCALL_EMAIL_SEND=false` verhindert weiterhin jede Sendung            |
| Fenster           | 23.11.2026 13:00–13:30 Europe/Berlin (`12:00–12:30Z`)                                        |
| Store             | `.local/oncall-drill/<neue Run-ID>/`, ausserhalb des Git-Verlaufs                            |

Der [versionierte Run-Plan](../../scripts/oncall-resend-prepared-drill.mjs)
ist vom historischen Run getrennt. Das State-Modell erlaubt eine streng
beschraenkte unfreigegebene Vorbereitung und eine einmalige, auditierte
Freigaberevision fuer exakt diesen Run und diese Correlation-ID:
keine abgeschlossene oder gestartete Phase, kein Dispatch, kein Receipt, kein
Human ACK, keine Transport-Evidence und keine beobachteten Zeitstempel.
`real=true` bezeichnet nur den vorgesehenen Live-Modus, keine Ausfuehrung.
`provider_confirmed=true` bindet den ausgewaehlten Provider, nicht die technische
Gueltigkeit eines API-Keys. Approve und Trigger vor Fensterbeginn werden
abgewiesen. Der Sendeschalter blieb `false`; es gab keine Live-Ausfuehrung und
keine API-Anfrage.

Status liest nur. Resume haengt ausschliesslich Resume-Audit und einen neuen
versiegelten Checkpoint an. Weder Vorbereitung noch Resume benoetigen einen
API-Key. Ein erneutes Prepare ueberschreibt keinen vorhandenen Run. Die
State-Chain erlaubt ausschliesslich die eine auditierte Zeitfensterrevision;
weitere Freigabeaenderungen sowie historische Fensteruebernahme werden abgelehnt.
Versiegelte Checkpoints wurden nicht manuell geaendert.

```powershell
$env:ONCALL_EMAIL_SEND='false'
$env:ONCALL_EMAIL_PROVIDER='resend'
pnpm drill:oncall:operator:status -- resend-20261123-6e190777-0b5b-4a2e-8d8e-d17d8de83fb6
pnpm drill:oncall:operator:resume -- resend-20261123-6e190777-0b5b-4a2e-8d8e-d17d8de83fb6
```

Die einmalige Fensterbindung erfolgte lokal mit `pnpm
drill:oncall:operator:bind-window`; sie sendet keine E-Mail. Die Freigabe erlaubt
eine moegliche spaetere Ausfuehrung nur im gebundenen Zeitfenster und nur mit
explizitem `ONCALL_EMAIL_SEND=true`. Dieser Schalter blieb fuer diese
Vorbereitung auf `false`.

Die Vorbereitung wurde einmal mit `pnpm drill:oncall:operator:prepare` erstellt.
Der neue Store wurde nie aus dem alten Run kopiert. Die alte Evidence und die
neue Vorbereitung werden weder vermischt noch nachtraeglich umgedeutet.

## Lokale Validierung

Die Tests verwenden eigene temporaere Stores und injizierte Mock-Transporte.
Status und Resume wurden zusaetzlich am neuen ungestarteten Store geprueft.
Late Primary ACK -> Fehler -> ACTIVE -> Eskalation nach Fristablauf -> Backup ACK
-> Resolve -> Finalize bleibt ausschliesslich eine synthetische Regression;
keiner dieser Ausfuehrungsschritte wurde am neuen real vorgesehenen Run ausgefuehrt.
Duplicate Protection, Tamper Protection, fehlende/teilweise Freigaben,
historische Fensteruebernahme und die Trennung der Run-/Correlation-Bindungen
werden negativ geprueft. Die globale Prozessumgebung bleibt SEND=false; nur
isolierte Mock-Testobjekte pruefen auch SEND=true. Der Offline-Netzwerk-Guard
blockiert externe Ziele.

**ONCALL_EMAIL_SEND=false — NO EXTERNAL REQUEST — NO EMAIL SENT.**
Kein Push, kein Deployment, keine Production-/Staging-Aenderung.

Pruefergebnis: 227 gezielte On-Call-Tests, alle 310 Node-Tests und alle 566
allgemeinen Tests in 55 Dateien bestanden. Die allgemeine Suite lief mit einem
Worker und dem bestehenden Offline-Guard samt lokalem localhost-zu-127.0.0.1-
Adapter ausserhalb der Windows-Sandbox (erforderlich fuer Benutzerabfrage und
temporaere PostgreSQL-Instanzen). Prisma-Generierung/TypeScript, ESLint, Prettier,
Build, Docs, Syntax/Whitespace und Secret-Scan (0 Findings) bestanden. Die
separate Demo-Integrationskette wurde mangels freigegebener Demo-Konfiguration
nicht erneut ausgefuehrt; kein Seed bestehender Datenbanken. Status und Resume
am neuen Store: PREPARED / NOT_EXECUTED, PRECHECK / IDLE / ACTIVE, keine
Transport- oder Human-Events. Alter Run und Sicherung: jeweils 21 Dateien,
SHA-256-identisch zum Verzeichnis vor dem Fix.

## Operational Finding: zweiter realer Drill

Beim zweiten realen Resend-Drill wurde der Trigger-Request begonnen. Der aeussere Runner brach ihn nach 3 Sekunden ab, waehrend der Resend-Transport ein eigenes Timeout von bis zu 10 Sekunden hatte. Es lag keine HTTP-Antwort, kein HTTP-Status und keine Provider-Message-ID vor. Der Versandstatus war deshalb `AMBIGUOUS`; der Run wurde korrekt fail-closed als `ABORTED / FAIL` behandelt und nicht erneut gesendet. Der Operator musste den Versandstatus reconciliieren.

Die Timeout-Hierarchie wurde korrigiert: Der Transport verwendet weiterhin 10 Sekunden; das Live-Phasenlimit wird daraus mit 2 Sekunden Abschlussreserve als 12 Sekunden abgeleitet. Damit gilt `runner timeout > transport timeout`. `TIMEOUT_UNKNOWN` wird in der Operator-CLI als sicherer Fehlercode ausgegeben. Ein ambiger Versand bleibt terminal, ohne Retry oder erneuten Trigger. Diese Finding und Korrektur muessen vor dem naechsten Drill beruecksichtigt sein.

Diese Codeaenderung nahm keine Aenderung am realen Run oder dessen Evidence vor. Es gab bei der Korrektur keinen externen Request und keinen Mailversand.

## Dritte Vorbereitung fuer das genehmigte Fenster

Der dritte Run verwendet neue IDs und einen eigenen Store unter `.local/oncall-drill/`:

| Merkmal                  | Wert                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------ |
| Run-/Drill-ID            | `resend-20261123-bfc8412a-73a2-4447-bd8d-f0a06efb1f7c`                                           |
| Correlation-ID           | `drill:6adc15db-3b43-4c0e-a755-d97e92476216`                                                     |
| Provider / Adressbindung | `resend`; Sender, Primary und Backup wie genehmigt im Run-Plan gebunden                          |
| ACK-Frist                | 300000 ms / 5 Minuten                                                                            |
| Timeout                  | Runner 12000 ms; Resend-Transport 10000 ms                                                       |
| Fenster                  | 23.11.2026 14:15-14:45 Europe/Berlin (`2026-11-23T13:15:00.000Z` bis `2026-11-23T13:45:00.000Z`) |
| Zustand                  | `PRECHECK / IDLE / ACTIVE / NOT_EXECUTED`                                                        |

Run 1 und Run 2 behalten ihre eigenen Run-/Correlation-Bindungen und Stores.
Run 3 wurde weder aus einem vorhandenen Store kopiert noch mit bestehender
Evidence vermischt. Die auditierte Fensterfreigabe gilt nur fuer die dritte
Run-ID und deren Correlation-ID. `ONCALL_EMAIL_SEND=false` bleibt gesetzt;
die Vorbereitung, Status-/Resume-Pruefung und Gate-Validierung erzeugen keinen
HTTP-Request und senden keine Nachricht. Erfolgreicher Transport, Transport-
Timeout, Late-ACK/Eskalation/Backup-ACK/Resolve/Finalize sowie Duplicate- und
Tamper-Schutz werden ausschliesslich durch isolierte Mock-Regressionen validiert.
