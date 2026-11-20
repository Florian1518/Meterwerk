# E-Mail-Kanal fuer den Human-On-Call-Drill

**EXTERNAL EMAIL TRANSPORT IMPLEMENTATION: LOCALLY VALIDATED**

**HUMAN EXTERNAL NOTIFICATION / ON-CALL: PENDING REAL HUMAN DRILL**

**PHASE 3 OPERATIONAL ACCEPTANCE: PENDING EXTERNAL VALIDATION**

Es besteht kein Versandauftrag. Diese Implementierung wurde ausschliesslich mit lokalen Fakes und Loopback-SMTP validiert. Es wurde keine externe Mail versendet und keine externe SMTP-Verbindung hergestellt. Der Standardmodus bleibt `DRY_RUN`.

## Genehmigungsgrundlage, keine aktive Freigabe

| Feld       | Geplante Bindung                                                                                         |
| ---------- | -------------------------------------------------------------------------------------------------------- |
| Absender   | alerts@alerts.meterwerk.store                                                                            |
| Primary    | Mahsa, mahsa.serajian02@gmail.com                                                                        |
| Backup     | Florian, mahsa.serajian@fesch-elektrotechnik.de                                                          |
| Fenster    | Abgelaufen, keine aktuelle Live-Freigabe: 16.11.2026, 10:00 bis 10:30 Europe/Berlin; 09:00 bis 09:30 UTC |
| ACK-Frist  | 5 Minuten ab bestaetigter SMTP-Annahme                                                                   |
| Eskalation | Fruehestens 10:05 lokal bei Annahme des Triggers um 10:00 und fehlendem bestaetigtem Primary ACK         |

Absender und Backup haben unterschiedliche Adressen. `backup_independent` wird aus `EMAIL_PLAN.email_from !== EMAIL_PLAN.backup_recipient` abgeleitet und ist aktuell `true`. Dies belegt keine organisatorische oder Provider-Unabhaengigkeit. Die Erreichbarkeit Florians ueber diese Mailbox muss organisatorisch bestaetigt werden.

Der Zeitfensterbeginn ist eingeschlossen, das Ende ausgeschlossen. Ausserhalb dieses Fensters bleibt Versand gesperrt. Ein abgelaufenes Fenster wird nicht automatisch verlaengert; ein neues Fenster erfordert eine ausdruecklich genehmigte Aenderung der versionierten Planung und einen neuen freigegebenen Run. Die injizierbare Uhr dient Tests; im Betrieb gilt die echte UTC-Systemzeit.

## Eine Architektur, zwei Transporte

Der bestehende `OnCallDrill` und `RunStore` bleiben die einzige Ablauf- und Recovery-Architektur. Der lokale `createEmailProvider` bleibt unveraendert auf Datei-Capture beschraenkt. Der neue [SMTP-Provider](../../scripts/oncall-smtp-provider.mjs) implementiert dasselbe Interface: `trigger`, `getReceipt`, `resolve`, `getResolveReceipt`. Die ausdrueckliche Eskalation verwendet `runner.escalate()` in der bestehenden HUMAN_ACK-Phase. Es gibt weder Scheduler noch automatische Versandversuche.

Beide Provider verwenden `renderDrillEmail` aus dem bestehenden E-Mail-Adapter. Trigger, Eskalation und Resolve enthalten TEST / DRILL, KEINE ECHTE STOERUNG, Drill-ID, Correlation-Key, Environment, Severity sowie UTC und lokale Zeit. Die Primary-Anweisung lautet: `Bitte innerhalb von 5 Minuten mit ACK <Drill-ID> antworten.` Resolve verwendet dieselbe Drill-ID und denselben Correlation-Key und ist als RESOLVED gekennzeichnet.

Der [SMTP-Transport](../../scripts/oncall-smtp-transport.mjs) verwendet die exakt gepinnte Bibliothek Nodemailer 10.5.0 fuer MIME, SMTP, Authentifizierung und TLS. `secure=true` aktiviert implizites TLS; `secure=false` verlangt STARTTLS. Zertifikatspruefung bleibt explizit eingeschaltet, mindestens TLS 1.2. Kein opportunistischer Klartext-Fallback, keine Credentials vor bestaetigter Verschluesselung, kein Pool und keine Wiederholung. Siehe [offizielle Nodemailer-SMTP-Dokumentation](https://nodemailer.com/smtp).

## Environment und Secret-Injection

| Variable                  | Bedeutung                                                                      |
| ------------------------- | ------------------------------------------------------------------------------ |
| `ONCALL_EMAIL_PROVIDER`   | Fuer SMTP exakt `smtp`                                                         |
| `ONCALL_SMTP_HOST`        | Vom Betreiber bestaetigter SMTP-Hostname; keine URL                            |
| `ONCALL_SMTP_PORT`        | Expliziter Port zwischen 1 und 65535                                           |
| `ONCALL_SMTP_SECURE`      | Explizit `true` fuer implizites TLS oder `false` fuer verpflichtendes STARTTLS |
| `ONCALL_SMTP_USER`        | Benutzername ausschliesslich aus Environment/Secret-Injection                  |
| `ONCALL_SMTP_PASSWORD`    | Passwort/App-Passwort ausschliesslich aus Environment/Secret-Injection         |
| `ONCALL_SMTP_AUTH_METHOD` | AUTO (Default), LOGIN, PLAIN oder CRAM-MD5; andere Werte werden abgelehnt      |
| `ONCALL_EMAIL_FROM`       | Exakt der geplante Absender                                                    |
| `ONCALL_EMAIL_PRIMARY`    | Exakt der geplante Primary Recipient                                           |
| `ONCALL_EMAIL_BACKUP`     | Exakt der geplante Backup Recipient                                            |
| `ONCALL_EMAIL_SEND`       | Nur exakt `true` erfuellt diese einzelne Versandvorbedingung                   |

CC/BCC sind unzulaessig, auch ueber Payload-Optionen. Eigene Envelope-, Header- oder To-Overrides werden abgelehnt. Abweichende Empfaenger oder Absender werden nicht normalisiert oder stillschweigend ersetzt.

`ONCALL_EMAIL_ENDPOINT` und `ONCALL_EMAIL_API_TOKEN` bleiben fuer einen optionalen kuenftigen API-Provider reserviert. Der alte `assertEmailLiveGate` ist ein weiterhin gesperrter Legacy-/API-Pfad; dessen bisheriger Schalter `YES` ermoeglicht keinen SMTP-Versand. SMTP verwendet ausschliesslich `assertSmtpGate` und den exakten Schalter `true`.

Credentials werden weder in Konfigurationsdateien, Run-State, Evidence, Logs noch Fehlermeldungen gespeichert. SMTP-Host und Benutzername werden ebenfalls nicht in Evidence uebernommen. Ein Hash der nicht geheimen Transportbindung sichert Host, Port, TLS und Adressen. Keine Hashes von Passwoertern werden persistiert.

## Live-Gates und Run-State

Vor jeder Verbindung und nochmals unmittelbar vor dem SMTP-Umschlag werden geprueft:

- `LIVE_DRILL`, Provider `smtp`, Environment `drill`, gueltige und konsistente Run-/Drill-/Correlation-ID.
- `ONCALL_EMAIL_SEND=true` und vollstaendige SMTP-Konfiguration.
- Exklusive RunStore-Sperre, validierte State-/Audit-Kette, aktiver und widerspruchsfreier Run; kein finalisierter oder abgebrochener Run.
- Persistierte `live_approval` mit `send_approved=true`, gueltiger Freigabereferenz, `provider_confirmed=true`, passendem `provider_binding`, bestaetigten Adressen und `window_confirmed=true` sowie exakt dem geplanten UTC-Fenster.
- Richtige Runner-Phase und vorab persistierter Dispatch-Intent fuer Trigger/Resolve. Payload-Hash und Aktion muessen passen.
- Keine ungeklaerten SMTP-Ergebnisse und kein bereits reservierter Versand derselben Aktion.

Die Freigabe ist Teil der unveraenderlichen Run-Bindung. Es wird hier kein genehmigter Live-Run angelegt. Ein Betreiber muss nach ausdruecklicher Freigabe den vorhandenen RunStore anlegen, den SMTP-Provider mit diesem Store binden und den vorhandenen Runner mit den geprueften Freigabefeldern verwenden. Die bestehenden CLI-Standard-/Resume-Befehle bleiben lokal; es gibt keinen neuen CLI-Versandbefehl und keine Konvertierung eines DRY_RUN in LIVE_DRILL. Vorherige lokale State-Dateien bleiben kompatibel. Live-Evidence ist von lokalem Cleanup ausgeschlossen.

## Fehler, Timeout und Recovery

Jede Aktion erhaelt vor dem ersten Netzwerkaufruf eine exklusive, dauerhafte Reservierung und einen versiegelten Intent im Run-Verzeichnis unter `smtp/<aktion>/`. Trigger, Eskalation und Resolve werden maximal einmal versucht, auch nach Auth-Fehler oder eindeutigem Reject. Ein serverseitig angenommener Versuch erhaelt eine separate unveraenderliche Result-Datei.

Fehlt nach Prozessabbruch das Ergebnis, gilt der Versuch als `AMBIGUOUS` mit `OPERATOR_REVIEW_REQUIRED`. Ein Timeout oder Verbindungsabbruch nach Beginn der SMTP-Submission ist ebenfalls unklar. Keine automatische Wiederholung. Operatoren muessen die dokumentierte Message-ID gegen SMTP-Logs/Provider-Nachweise pruefen. SMTP bietet hier keine allgemeine Receipt-Abfrage; lokale Receipt-Abfragen lesen ausschliesslich dauerhaft gespeicherte Annahmen. Dateien duerfen nicht geloescht oder zur Erzwingung eines Retry umgeschrieben werden.

Ein eindeutig gespeichertes SMTP_ACCEPTED kann die bestehende Runner-Recovery nach einem Crash zwischen SMTP-Annahme und Runner-Checkpoint versoehnen, ohne erneut zu senden. Unklare oder fehlgeschlagene Ergebnisse blockieren den Run beziehungsweise verlangen Review. Timeout/Abort schliessen die Verbindung. Die Transportfrist betraegt hoechstens 10 Sekunden und wird durch das verbleibende Zeitfenster sowie den Runner-Timeout begrenzt.

## Human ACK und Eskalation

Eine SMTP-Annahme ist weder Mailboxzustellung noch Human ACK. Lokale Capture-Tests verwenden weiterhin ausschliesslich `synthetic_human_ack`. LIVE_DRILL lehnt diesen Typ ab. Ein echter ACK muss vom Operator anhand der tatsaechlichen Antwort `ACK <Drill-ID>` samt Primary-Identitaet dokumentiert werden: `kind=human_ack`, `actorRef=primary-recipient`, genehmigte Primary-Adresse, `identityConfirmed=true`, Evidence-Referenz und echte UTC-Zeitstempel. Es gibt keinen automatischen Postfachleser und keine automatische ACK-Erzeugung.

Ohne rechtzeitigen bestaetigten Primary ACK kann der Operator nach fuenf Minuten ausdruecklich `runner.escalate()` ausfuehren. Auch dafuer gelten alle Live-Gates und das Zeitfenster. Der bestehende Erfolgsablauf verlangt weiterhin einen rechtzeitigen Primary ACK vor Resolve. Eine Eskalation allein macht einen fehlgeschlagenen Human-Drill nicht erfolgreich; ein verspäteter/fehlender Primary ACK bleibt ein operativer Fehler und verlangt Review. Der SMTP-Provider kann Resolve in der regulaeren RESOLVE-Phase versenden; ein abgebrochener Run wird nicht automatisch fuer Resolve wieder geoeffnet.

## Evidence

Das bestehende `email`-Supplement bleibt erhalten und enthaelt zusaetzlich `transportEvents` fuer `trigger`, `escalation` und `resolve`:

- `provider`, `classification`, `drill_id`, `correlation_key`.
- `provider_message_id` und `message_id_source=CLIENT_GENERATED_RFC5322`: die tatsaechlich im MIME-Header gesendete Message-ID, keine behauptete serverseitige Queue-ID.
- `send_attempt_timestamp`, `server_accept_timestamp` bei bestaetigter Annahme, `recipient`.
- `transport_result` und `ambiguity_state`, ausserdem der Payload-Hash zur Recovery-Bindung.

SMTP_ACCEPTED belegt nur die SMTP-Serverannahme. Rohantworten, Auth-Header, Zugangsdaten und vollstaendige Nachrichtentexte fehlen in SMTP-Evidence. Die RunStore-Hashes erkennen Beschaedigungen; sie sind keine Signatur gegen lokale Schreibberechtigte.

## Preflight und lokale Tests

```sh
pnpm drill:oncall:email:preflight
pnpm drill:smtp:validate
pnpm drill:email:validate
```

Preflight prueft ausschliesslich Konfiguration/Syntax. Es werden kein Transport konstruiert, keine DNS-Anfrage und keine SMTP-Verbindung ausgefuehrt. Der Erfolg ist keine Versandfreigabe. Alle Argumente, insbesondere Connectivity-Optionen, werden abgelehnt. Der separate Befehl `pnpm drill:oncall:email:verify` ist ein externer Connectivity-/Authentication-Test und darf nur nach ausdruecklichem Auftrag ausgefuehrt werden. Er verlangt `ONCALL_EMAIL_SEND=false`, nutzt Nodemailer `transporter.verify()` mit verpflichtendem TLS/STARTTLS, Zertifikatspruefung und `forceAuth=true`. Er startet keinen Drill, erzeugt keine Freigabe und ruft keine Versandfunktion auf. Erfolg meldet ausschliesslich `SMTP CONNECTIVITY/AUTH: VERIFIED; NO EMAIL SENT`; Fehler nur die Klasse CONFIG, DNS, TCP, TLS, AUTH oder SMTP. Rohfehler und Secrets werden nicht ausgegeben. Es gibt keine Wiederholung mit schwaecheren TLS-Einstellungen. Die lokalen Test-Suites verwenden weiterhin den unveraenderten Netzwerk-Guard; der genehmigte reale Verify wird separat ohne diesen Offline-Guard gestartet.

SMTP-Tests nutzen lokale Fakes sowie echtes Nodemailer gegen einen temporaeren SMTP-Server auf 127.0.0.1. Ein lokal erzeugtes, kurzlebiges Testzertifikat wird ausschliesslich im Test als CA vertraut; die Zertifikatspruefung bleibt aktiv. Der Netzwerk-Guard erlaubt TCP/TLS nur zu 127.0.0.1 und blockiert externe DNS-/TCP-/TLS-/HTTP-/UDP-Pfade. Fuer die Testzertifikate wird lokal OpenSSL benoetigt (Windows: Git for Windows). Ergebnisse und Grenzen stehen im [Validierungsnachweis](VALIDATION.md).

## SMTP-Authentifizierung diagnostizieren (ohne Nachricht)

`pnpm drill:oncall:email:diagnose` erfordert expliziten Auftrag und dieselbe geschuetzt injizierte Konfiguration wie Verify, zwingend `ONCALL_EMAIL_SEND=false`. Keine Secrets in Argumenten oder Logs. Der Befehl meldet pro Versuch DNS, TCP, TLS, TLS-Version, Zertifikatspruefung, bekannte angebotene AUTH-Mechanismen, tatsaechliche Nodemailer-Methode, Fehlerklasse, Nodemailer-Code, Command, SMTP-/Enhanced-Status und sanitisierten Antworttext. NOT_OBSERVED bedeutet nicht gemessen, nicht erfolgreich (etwa DNS bei einer IP-Adresse). Unbekannte Antwortwoerter werden als [REDACTED] ausgegeben; eine vollstaendige Serverantwort wird absichtlich nicht reproduziert.

Die Diagnose verwendet Nodemailer connect/login/close als reine Auth-Pruefung, ohne MailComposer, sendMail oder Envelope. Jeder Versuch hat eine eigene Verbindung: AUTO, danach LOGIN und PLAIN nur soweit angeboten. AUTO folgt Nodemailers Auswahl (10.5.0 bevorzugt PLAIN vor LOGIN). Die Konfigurationsauswahl gilt fuer den normalen Verify und den bestehenden Transport; die Diagnose vergleicht bewusst die drei Methoden unabhaengig davon. CRAM-MD5 kann explizit mit dem einfachen Verify geprueft werden. Keine automatische Konfigurationsaenderung, kein MAIL FROM, RCPT TO oder DATA. TLS-Zertifikatspruefung und mindestens TLS 1.2 bleiben verpflichtend.

Wenn LOGIN erfolgreich ist und AUTO scheitert, muss fuer diesen Provider explizit `ONCALL_SMTP_AUTH_METHOD=LOGIN` gesetzt werden. Das Diagnosewerkzeug meldet diese Empfehlung, setzt sie aber nicht. Wenn alle versuchten Methoden mit AUTH scheitern, muessen sehr wahrscheinlich die Credentials bzw. ein separates SMTP-Kennwort geprueft werden. Ein erfolgreicher Outlook-Versand beweist nicht, dass identische SMTP-Credentials und Auth-Verfahren verwendet wurden. Abschluss stets `NO EMAIL SENT`.

Lokale Regression: `node --import ./scripts/oncall-network-guard.mjs --test tests/oncall-smtp-verify.test.mjs tests/oncall-smtp.test.mjs`. Der externe Diagnosebefehl laeuft separat ohne Offline-Guard.

Validierungsstand dieser Erweiterung: 60 SMTP-Tests einschliesslich realer Loopback-TLS/Auth-Protokolltests bestanden; 566 allgemeine Tests bestanden. Prisma-Generierung, Typecheck, Lint und Build bestanden (Generierung/Build mit rein lokalem Codegen-DATABASE_URL-Platzhalter, keine Datenbankverbindung). Secret-Scan ohne Findings. `test:integration` bleibt durch die fehlende lokale Demo-Konfiguration geschuetzt blockiert; keine bestehende Datenbank wurde geseedet oder veraendert.

Reale, ausschliesslich lesende TLS-/EHLO-Pruefung von `smtp.securewebsystems.net:465`: TLS 1.3, Zertifikatspruefung erfolgreich, AUTH PLAIN und LOGIN angeboten. Keine Authentifizierung mangels bereitgestellter geschuetzter Credentials. AUTO/LOGIN/PLAIN daher fuer dieses Konto noch NICHT GEPRUEFT; kein Erfolg und kein neuer AUTH-Fehler behauptet. Der Diagnose-CLI endet ohne Konfiguration mit CONFIG vor Netzwerkzugriff. Die vorher gemeldete AUTH-Ablehnung ist damit noch nicht abschliessend eingegrenzt. NO EMAIL SENT.

## Resend-Erweiterung

Der separate [Resend-Provider](resend-human-drill-channel.md) implementiert dasselbe Drill-/Evidence-/Resume-Interface mit eigenen Gates und Transport-Receipts. SMTP bleibt unveraendert. Konfiguration und rein lokaler Preflight sind dort beschrieben; keine externe API-Anfrage oder echte Nachricht wurde zur Vorbereitung ausgefuehrt.
