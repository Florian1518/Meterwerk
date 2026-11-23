> Historischer Vorbereitungsstand. Der reale Lauf endete spaeter mit ABORTED / FAIL:
> Trigger akzeptiert, Primary-Mail laut Operator empfangen, Primary ACK verspaetet;
> der damalige Bug sperrte durch Terminalisierung die Eskalation. Fix:
> `61e0bb2a71903ce545e80d0bce01a584ca11ff1c`. Alle 21 Run-Evidence-Dateien bleiben
> immutable. Aktueller Befund, Aufbewahrung und neue unfreigegebene Vorbereitung:
> [Retry-Vorbereitung](RESEND-RETRY-PREPARATION.md). Die folgenden Freigaben und
> Nichtausfuehrungs-Aussagen beschreiben ausschliesslich den damaligen Planstand.

﻿# Human-On-Call-Drill am 23.11.2026 — vorbereitet, nicht ausgefuehrt

- Drill-ID / Run-ID: `resend-20261123-9533d9f7-6721-408b-8a42-009b5e57bfee`
- Correlation-ID: `drill:ab224de3-39f5-486e-8689-15545bb4b8b6`
- Provider: `resend`
- Absender: `alerts@alerts.meterwerk.store`
- Primary: `mahsa.serajian02@gmail.com`
- Backup: `mahsa.serajian@fesch-elektrotechnik.de`
- Fenster: **23.11.2026 10:00–10:30 Europe/Berlin**, entsprechend **09:00–09:30 UTC**, Ende exklusiv.
- ACK-Frist: 5 Minuten ab API-Annahme des Triggers; bei planmaessiger Annahme um 10:00 bis 10:05 lokal.
- `backup_independent=true`; dies bezeichnet unterschiedliche Adressen.
- `ONCALL_EMAIL_SEND=false`; **NO EMAIL SENT**.

## Freigabe und persistierter Zustand

Der konkrete Benutzerauftrag genehmigt die Vorbereitung genau dieses Drills. Die adressgebundene Run-Freigabe liegt im [initialen RunStore-Checkpoint](prepared-runs/resend-20261123-9533d9f7-6721-408b-8a42-009b5e57bfee/checkpoints/00000001.json). `send_approved=true` bildet die Genehmigung dieses kuenftigen Drills ab, nicht den aktuellen Versandzustand. Der separate Send-Schalter bleibt `false`; es gibt keinen Scheduler und keine automatische Aktivierung. Vor Versand ist ein ausdruecklicher Ausfuehrungsauftrag erforderlich.

Der [versionierte Einzelplan](../../scripts/oncall-resend-planned-drill.mjs) bindet das neue Fenster ausschliesslich an diese Run-ID, Correlation-ID und Freigabereferenz. Andere Runs koennen dieses Fenster nicht uebernehmen; fuer sie bleibt der historische EMAIL_PLAN abgelaufen. SMTP erhaelt kein neues Fenster. Bestehende Adress-, Phasen-, Intent-, Einmalversand- und Resume-Gates bleiben aktiv. Die geschuetzte Environment-Datei bleibt unveraendert.

Der RunStore befindet sich unter `docs/operations-acceptance/prepared-runs/<Run-ID>` und steht auf `PRECHECK / IDLE`, `NOT_EXECUTED`. Keine Phase wurde ausgefuehrt. `real=true` kennzeichnet nur den vorgesehenen Live-Modus, keine reale Ausfuehrung. Der initiale Checkpoint ist versiegelt; spaetere Aenderungen erfolgen nur ueber den bestehenden RunStore mit neuen Revisionen. Keinen zweiten Run oder kopierten aktiven Store anlegen. Kein Secret gehoert in diesen Store.

## Geplanter Ablauf

1. Um 10:00 lokal: nach explizitem Ausfuehrungsauftrag und Pruefung aller Gates genau ein Trigger an Primary. Kennzeichnung: `TEST / DRILL – KEINE ECHTE STÖRUNG`. Die [Vorschau](prepared-runs/resend-20261123-9533d9f7-6721-408b-8a42-009b5e57bfee/trigger-preview.txt) ist keine Send-Evidence.
2. Erwartete Antwort: `ACK resend-20261123-9533d9f7-6721-408b-8a42-009b5e57bfee`. Operator dokumentiert Identitaet, Empfangsnachweis, echten ACK-Zeitpunkt und Evidence-Referenz. API-Annahme allein ist weder Zustellung noch ACK.
3. Ohne rechtzeitiges Primary-ACK: fruehestens fuenf Minuten nach API-Annahme Eskalation an Backup (bei Annahme um 10:00 ab 10:05). Kein automatischer Retry; unklare Transportergebnisse erfordern Review.
4. Nach bestaetigtem ACK bzw. dokumentiertem Eskalationspfad ist Resolve mit derselben Correlation-ID vorgesehen, innerhalb des Fensters.
5. Reviewer prueft die realen Belege und bestaetigt das Endergebnis. Keine nachtraeglich erfundenen Zeitstempel oder Erfolgswerte.

**Unterstuetzte Abschlusswege:** Der Runner akzeptiert rechtzeitiges Primary-ACK oder nach nachgewiesener Eskalation ein bestaetigtes Backup-ACK. Backup-ACK erfordert `kind: human_ack`, `actorRef: backup-recipient`, den exakten Backup-Empfaenger, `identityConfirmed: true`, diese `runId` und `correlationKey`, echten Empfangs-/ACK-Zeitpunkt sowie eine konkrete Evidence-Referenz. Empfang und ACK duerfen nicht vor der erfolgreichen Eskalationsannahme liegen. Resolve bleibt an denselben Incident und dieselbe Correlation-ID gebunden. Ein spaetes Primary-ACK bleibt ein Fehler; es wird nicht automatisch in ein Backup-ACK umgedeutet.

Der Standard-CLI bleibt ausschliesslich fuer lokale Validierung bestimmt. Diese Erweiterung startet keinen Run, aktiviert keinen Scheduler und ersetzt keinen ausdruecklichen Ausfuehrungsauftrag. Der vorbereitete versiegelte Checkpoint bleibt unveraendert bei `PRECHECK / IDLE`; Versand bleibt `false`.

## Evidence

Das [Evidence-Arbeitsblatt](prepared-runs/resend-20261123-9533d9f7-6721-408b-8a42-009b5e57bfee/evidence-worksheet.json) haelt Trigger-Sendezeit, Resend Message-ID, Primary-Empfang/Zustellung soweit verfuegbar, Human-ACK-Zeitpunkt und Referenz, Eskalation erforderlich ja/nein, Eskalations-ID/-Pfad, Resolve-ID, Endergebnis und Reviewer-Bestaetigung bereit. Alle beobachtungsabhaengigen Werte bleiben `null`, Endergebnis `NOT_EXECUTED`. Das Arbeitsblatt ersetzt nicht die validierte Runner-Evidence. API-Annahme und Postfachzustellung getrennt erfassen; unbekannte Zustellung bleibt unbekannt.

## Lokale Validierung der Vorbereitung

187 On-Call-/Resend-/SMTP-/Resume-/Evidence-Tests bestanden unter dem Offline-Netzwerk-Guard, darunter vier neue Tests fuer den persistierten ungestarteten Run, `SEND=false`, exakte Fenstergrenzen und fremde Run-/Correlation-/Freigabebindungen. Die Pruefung des offenen Zeitfensters verwendet nur die reine Gate-Funktion und eine Testvariable; weder Prozess-Environment noch geschuetzte Datei wurden auf Versand umgestellt.

Der bestehende Preflight bestand mit geschuetzt geladenen Werten und Netzwerk-Guard: `RESEND CONFIGURATION: VALID; NO NETWORK; NO SEND`, `ONCALL_EMAIL_SEND=false`. Prisma-Generierung, TypeScript, ESLint, Build, Prettier, Dokumentationspruefungen, Secret Scan (0 Findings) und Syntax-/Whitespace-Pruefung bestanden. 566 allgemeine Testfaelle bestanden; ein Windows-EPERM bei der temporaeren Datenbankbereinigung wurde durch einen erfolgreichen isolierten Wiederholungslauf der betroffenen Suite geklaert. Die Integrationskette bleibt mangels lokaler Demo-Konfiguration wie zuvor gesperrt und wurde nicht erneut gestartet. Keine Produktions-/Staging-Aenderung, kein Push, kein Deployment, keine externe API-Anfrage. **NO EMAIL SENT**.

## Validierung der Backup-ACK-Erweiterung

206 On-Call-/Resend-/SMTP-/Resume-/Evidence-Tests bestanden, darunter 19 neue Tests. Abgedeckt sind beide ACK-Pfade, fehlende/vorzeitige Eskalation, falsche Empfaenger-/Run-/Correlation-Bindung, fehlende Identitaetsbestaetigung, synthetisches ACK im Live-Pfad, doppelte Trigger/Eskalation/Resolve, Aktionen nach Finalisierung, widerspruechliche Evidence und Wiederaufnahme vor/nach Eskalation, nach Backup-ACK sowie nach ACK-Audit vor Checkpoint. Reale Providerzugriffe sind durch Mock-Transporte und Offline-Netzwerk-Guard ausgeschlossen.

566 allgemeine Tests, Prisma-Generierung, TypeScript, ESLint, Build, Prettier, Dokumentationspruefungen, Secret Scan (0 Findings) und Syntax-/Whitespace-Pruefung bestanden. Die separate Integrationskette bleibt mangels lokaler Demo-Konfiguration wie zuvor gesperrt. Der geschuetzte Resend-Preflight bestand erneut; `ONCALL_EMAIL_SEND=false` ist bestaetigt. Der initiale versiegelte Run-Checkpoint blieb unveraendert; das Arbeitsblatt erhielt ausschliesslich leere ACK-Pfadfelder. Kein Push, kein Deployment, keine Produktions-/Staging-Aenderung, keine externe API-Anfrage. **NO EMAIL SENT**.

## Operator-Runbook fuer das genehmigte Zeitfenster

Die Befehle sind ausschliesslich fuer den vorbereiteten Run und das Fenster am 23.11.2026, 10:00–10:30 Europe/Berlin (09:00–09:30 UTC) bestimmt. Secrets werden in die aktuelle PowerShell-Prozessumgebung geladen; der Loader gibt keine Werte aus und verlangt `ONCALL_EMAIL_SEND=false`. Approval prueft die Freigaben und sendet nichts. Die Sendeschranke wird nur durch den Operator waehrend des Zeitfensters ausdruecklich auf `true` gesetzt. Der Preflight ist lokal und fuehrt keine Netzwerkanfrage aus. Operatoren erfassen ausschliesslich reale menschliche Beobachtungen; keine ACK-Eingabe simulieren.

```powershell
. .\scripts\load-oncall-resend-env.ps1
pnpm drill:oncall:email:resend:preflight
pnpm drill:oncall:operator:status -- resend-20261123-9533d9f7-6721-408b-8a42-009b5e57bfee
$env:ONCALL_EMAIL_SEND='true'
pnpm drill:oncall:operator:approve -- resend-20261123-9533d9f7-6721-408b-8a42-009b5e57bfee
pnpm drill:oncall:operator:trigger -- resend-20261123-9533d9f7-6721-408b-8a42-009b5e57bfee
pnpm drill:oncall:operator:ack-primary -- resend-20261123-9533d9f7-6721-408b-8a42-009b5e57bfee
pnpm drill:oncall:operator:escalate -- resend-20261123-9533d9f7-6721-408b-8a42-009b5e57bfee
pnpm drill:oncall:operator:ack-backup -- resend-20261123-9533d9f7-6721-408b-8a42-009b5e57bfee
pnpm drill:oncall:operator:resolve -- resend-20261123-9533d9f7-6721-408b-8a42-009b5e57bfee
pnpm drill:oncall:operator:finalize -- resend-20261123-9533d9f7-6721-408b-8a42-009b5e57bfee
pnpm drill:oncall:operator:status -- resend-20261123-9533d9f7-6721-408b-8a42-009b5e57bfee
$env:ONCALL_EMAIL_SEND='false'
```

ACK-, Eskalations- und Resolve-Aufrufe sind bedingte Schritte: Primary-ACK und Backup-ACK nicht beide erfassen; Backup-ACK nur nach erfolgreicher Eskalation ab 10:05 Uhr. Resolve genau einmal nach einem gueltigen ACK-Pfad. API-Annahme wird als `provider_accepted` erfasst; ohne Resend-Delivery-Webhooks bleibt `delivery_confirmed` unbestaetigt. Nach Prozessabbruch Run-Status pruefen und denselben Befehl gemaess State fortsetzen. Ein unklarer Sendeausgang verlangt Operator-Review und keinen automatischen Wiederholungsversuch. Der letzte Befehl setzt den PowerShell-Sendeschalter wieder auf `false`.
