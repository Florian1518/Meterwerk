# Reale Staging Recovery – Execution Package

Stand: 25.11.2026 UTC, Ausgangsbasis `f07c315eca9334875a4ac60a1f594b3dfa446fd4`.
**Staging Recovery Preparation: READY. Staging Recovery Execution: BLOCKED.**
**IAM Least Privilege: BLOCKED – awaiting real IONOS ContractUserId.**
RPO/RTO bleiben PENDING; Hardware bleibt später separat. Verbindliche
Gesamtbewertung und Closure-Reihenfolge: [ASSESSMENT](ASSESSMENT.md).

Dieses Paket ist die konkrete Ergänzung zum [Recovery-Runbook](STAGING-RECOVERY-RUNBOOK.md).
Es enthält keinen Restore-Executor und startet keine Prozesse oder Infrastruktur.
Ein echter Lauf erfolgt später manuell durch den autorisierten Operator mit
PostgreSQL-/Providerwerkzeugen. Für den beschriebenen Full-Backup-Pfad ist keine
weitere Anwendungscodeänderung vorgesehen. Exakte Providerverfahren, Zielkonfiguration,
Befehlsdateien und deren Freigaben müssen die Infrastrukturverantwortlichen liefern.
Snapshot/PITR sind nur mit einem vom Provider bestätigten, passenden Verfahren
zulässig; das lokale synthetische PITR-Script ist kein Live-Executor.

## Run-State und Offline-Preflight

[staging-recovery-run-state.json](staging-recovery-run-state.json) ist der einzige
vorbereitete Run-State dieses Pakets: `NOT_EXECUTED / BLOCKED`, alle Infrastruktur-IDs,
Run-ID und Freigaben `null`, jede Phase `NOT_RUN`, Messungen `null`. `null` bedeutet
**BLOCKED: externer Input fehlt**, niemals einen gültigen Ersatzwert. Keine Kopie
der Human-Drill-Evidence. Vorlagen und bestehende reale Evidence bleiben unverändert.

Aktuellen Zustand rein lokal prüfen:

```powershell
node scripts/staging-recovery-preflight.mjs --validate-only docs/operations-acceptance/staging-recovery-run-state.json
```

Ausgabe: JSON mit `status: "BLOCKED"`, Exitcode 2 und allen fehlenden/ungültigen
Feldpfaden. Ein vollständig ausgefülltes, konsistentes Paket im offenen Fenster
ergibt exakt `status: "READY FOR REAL RECOVERY"`, Exitcode 0, weiterhin
`executionStatus: "NOT_EXECUTED"`. Der Preflight liest ausschließlich die angegebene
JSON-Datei und die lokale Uhr. Kein Environment-Laden, Netzwerk, Provider-SDK,
Subprozess, Restore, Schreiben oder automatisches Resume. Auch unbekannte Felder,
Secrets, URLs statt opaker Referenzen und alte v1-Pläne werden abgelehnt.

Der Operator hält eine private Arbeitskopie außerhalb des Repositorys; der
versionierte Ausgangszustand bleibt BLOCKED. Später denselben Befehl mit dem
absoluten Pfad dieser Arbeitskopie ausführen. Ausschließlich tatsächliche Angaben
übernehmen; keine IDs aus Tests. Nach vollständiger Planbindung den kanonischen
Hash lokal ausgeben (kein GO und keine Mutation):

```sh
node --input-type=module -e 'import fs from "node:fs"; import {planSha256} from "./scripts/recovery-execution-package.mjs"; console.log(planSha256(JSON.parse(fs.readFileSync(process.argv[1],"utf8")).plan));' "$RECOVERY_PACKAGE"
```

`RECOVERY_PACKAGE` muss explizit auf die private Datei gesetzt sein. Alle sechs
Freigaben tragen diesen Hash, ihre echte Referenz, Person und UTC-Zeit. Änderungen
an Quelle, Ziel, Rechten, Scope, Befehlen oder Fenster machen alte Freigaben ungültig.
Zuerst alle strukturellen Fehler beheben, danach prüft der Preflight die semantischen
Bindings. Vor Fensterbeginn bleibt der Status BLOCKED, auch bei fertigen Freigaben.

**Aussagegrenze:** Der Preflight prüft die attestierten Angaben, nicht die Existenz
oder Echtheit beim Provider. Referenzierte Artefakte werden nicht automatisch geladen.
Owner und Reviewer müssen Originalbelege, SHA-256, Identitäten und Ressourcen vor GO
prüfen. Ein selbst eingetragenes `true` oder ein selbst berechneter Hash ist keine
Freigabe. READY ist weder Ausführungsauftrag noch bestandene Recovery.

## A. Recovery Source

Storage-/Data-Owner liefert `plan.source`: Provider, Account, Region, exakte
`resourceRef`, unveränderliche `versionRef` (Objektversion/Snapshot-ID),
`manifest.ref/sha256`, Archiv-SHA-256/Bytegröße, Backup-Zeitpunkt UTC,
ausgewählten Recovery Point UTC, Verschlüsselungsreferenz und Integritätsbeleg
mit tatsächlichem Prüfzeitpunkt. Keine Schlüsselwerte im Paket.

- Full Backup: verschlüsseltes PostgreSQL-Custom-Format und Manifest mit
  PostgreSQL-/Toolversion, Migration, Source-SHA und konsistentem Snapshotbezug.
  `backupAtUtc` bezeichnet abgeschlossene Erfassung; der Snapshot-/Commitstand
  kann früher liegen. Dateimtime und Uploadzeit sind kein Recovery Point.
- Snapshot: unveränderliche Provider-ID, konsistenter DB-/Storage-Snapshot,
  genehmigtes Clone-to-new-target-Verfahren und Export-/Integritätsmanifest.
- PITR: verifiziertes Base-Backup plus lückenlose WAL-/Timeline-Kette bis zum
  ausgewählten Punkt, exakte Target-Time/LSN und Providerverfahren. Ohne
  `walCoverageEvidence` bleibt PITR BLOCKED; aktuell ist keine reale Kette belegt.

`expectedDataStateRef` benennt erwartete Migration, synthetische Tenants/Probes,
Counts/Checksums und Attachment-Versionen. `commitJournalRef` und
`clientAckJournalRef` verbinden bestätigte Business-Events mit Commitzeit/LSN.
Nur genehmigte Non-Production-Daten, keine Kundendaten. Ein tägliches Full Backup
belegt nicht automatisch RPO ≤300 s. Der restaurierte Frontier wird erst nach
Restore bestimmt und ersetzt die bloß ausgewählte Zeit in der tatsächlichen Messung.

## B. Isolated Recovery Target

Provider-Owner stellt einen **separaten dedizierten Non-Production-Host/Account-Scope**
bereit, getrennt von aktivem Staging und Production. `targetRef`, `hostRef`, Account,
Region, `databaseHostRef`, Attachment-Ziel, MQTT-Ziel und Netzwerk werden einzeln
erfasst. Owner benennt auch die ausgeschlossenen aktiven Staging-/Production-Ziele
als opake Inventarreferenzen; der Preflight kontaktiert sie nicht.

Namenskonvention: Projekt `meterwerk-recovery-<vom Operator vergebener Suffix>`,
DB `meterwerk_recovery_<vom Operator vergebener Suffix>`, Environment
`staging-recovery` im Paket, Anwendungsmodus `METERWERK_ENV=staging`.
`NODE_ENV=production` ist ausschließlich der optimierte Node-Buildmodus und keine
Erlaubnis für ein Production-Ziel. Ressourcen werden erst nach späterem Auftrag erstellt.

Erforderlich: leere PostgreSQL-DB mit passender Major-Version und separatem Volume,
privater Attachment-Storage mit geprüfter Kopie, isolierter MQTT-mTLS-Broker für
Softwaretests, Web, Rules-/Rollout-/MQTT-Worker, Migration-Runner. Alle fünf Imagearten
sind per Digest gebunden; alle Worker verwenden den genehmigten Worker-Digest.
Vorab installierte Werkzeuge: passende PostgreSQL-Clients, `age` bei age-Archiv,
Provider-CLI und Container-Runtime gemäß freigegebenem Hostverfahren.

Keine Produktionsrouten, kein Traffic-Cutover, keine echte Geräteanbindung. Netzwerk
privat; DB/MQTT ohne öffentliche Ports, Web nur privat/Loopback. Egress nach Production,
aktivem Staging, E-Mail-, Webhook- und Geräte-Endpunkten gesperrt; nur gesondert
genehmigter Quell-Read/Decrypt und Audit-Zielzugriff. Wiederhergestellte Queues werden
vor Workerstart geprüft/quarantänisiert. Keine externen Nachrichten aus alten Jobs.
Frische Session-/Transportzugänge; benötigte Entschlüsselung bestehender Daten nur
über freigegebene Key-Referenzen. Keine übernommenen Demo-/Default-Credentials.

`configuration.ref/sha256` ist eine vom Betreiber gelieferte, geprüfte
Recovery-Konfiguration mit eigenem Projekt/Volumes/Origin/DB-Namen. Die vorhandenen
Staging-Compose-Dateien und `verify-staging-config.mjs` sind **nicht** diese
Konfiguration: feste DB-Namen, Domain und Projekt `meterwerk-staging` passen nicht.
Kein Aufruf dieser Deploy-Befehle gegen aktives Staging. Reviewer bestätigt die
vollständige Recovery-Konfiguration unter `configurationReviewRef`.

## C–D. Temporary Principal und Freigaben

`principalRef` und echte `contractUserId` fehlen weiterhin. IAM bleibt BLOCKED.
Provider-/Security-Owner muss reale erlaubte und verweigerte Aktionen nachweisen.
Die sieben abstrakten Capability-Namen im Schema sind **keine IONOS-API-Rechtenamen**:
versioniertes Quelllesen, Entschlüsseln, Ziel-Restore, Migration, Servicebetrieb,
Validierung und Cleanup ausschließlich der Run-Ressourcen. Provider-Zuordnung
und Negativtests liegen als gehashte Belege vor. Keine Quellmutation/-löschung,
kein Wildcard-/Admin-Konto, kein Production-Zugriff. DB-Rolle nur für die neue DB;
kein clusterweites Superuserrecht. Infrastrukturanlage durch separaten genehmigten
Provisionierungsprozess, falls der temporäre Operator dies nicht darf.

Principal-Laufzeit deckt das gesamte Fenster inklusive Cleanup; danach Widerruf
mit Beleg. Audit/Logging ist Pflicht. Zugang über privaten Secret-Store und z. B.
restriktive libpq-Service-/Passfile-Konfiguration, niemals CLI-Passwort, URL im Paket
oder Environment-Dump. Keine Defaultwerte für Host, DB, User oder Authentifizierung.

Sechs planhashgebundene Approvals: Source, Target, Principal, Change, Cleanup,
Reviewer. Change Owner, Operator, Observer und unabhängiger Reviewer sind benannt;
Operator und Reviewer dürfen nicht identisch sein. Alle Freigaben liegen vor dem
Fensterbeginn. Festzulegen sind UTC-Fenster, Rollback-/Abort-Prozedur, Cleanup-Inventar,
Evidence-Store/Zugriff, mindestens 90 Tage Retention, Mess-/Business-/Integritätsverfahren,
Lastprofil, Clock-Uncertainty und Stabilitätsdauer. RPO/RTO-Testziele bleiben 300/14400 s.

## E. Ausführungskarte – nur nach späterem ausdrücklichem Auftrag

Jede Zeile besitzt im Paket `operation.commands.<PHASE>.ref/sha256`: eine geprüfte
Befehlsdatei mit exakter Zielbindung und ohne Secrets. Diese Dateien sind externe
Operatorinputs, keine automatisch ausgeführten Strings. Die folgende Reihenfolge
ist verbindlich. Kein generischer `restore`-/`resume`-Schalter im Preflight.

| Phase                    | Operatoraktion / Stop-Bedingung                                                                                                                                       | Konkrete Evidence                                                                                                   |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| PREFLIGHT                | Paket im offenen Fenster erneut prüfen; Originalfreigaben und Planhash abgleichen; Incident T0 erfassen; private Zielkonfiguration prüfen                             | Preflight-JSON, Change-/Reviewerbelege, Clock-Baseline                                                              |
| SOURCE_VALIDATION        | Exakte Version lesen; Ciphertext-Hash/Bytegröße gegen Manifest, Entschlüsselung und Archive-Listing prüfen; Snapshot/PITR gemäß Providerrezept                        | Provider-Metadatenexport, Manifest/Hashes, verschlüsselte Originalreferenz, Exitcodes; keine Daten-/Schlüssel-Dumps |
| TARGET_VALIDATION        | Eigene Host-/Account-/DB-Identität, Leere, Isolation, keine Kundenrouten, ausgehende Sperren und frische Volumes bestätigen                                           | Inventar, lesende SQL-/Netzprüfung, Konfigurationshash; keine Restore-Aktion bei Abweichung                         |
| RESTORE_START            | Timestamp unmittelbar vor Restore; genehmigtes Verfahren in neuer Ziel-DB/Volume starten                                                                              | Operator, Source/Target-ID, Befehlsreferenz/-hash, Startzeit                                                        |
| RESTORE_COMPLETION       | Erfolgscode und tatsächliches Ende erfassen; PostgreSQL aus Recovery; Attachments konsistent restaurieren                                                             | Restore-/Storage-Logs, Versions-/Hashabgleich, Ende und Ergebnis                                                    |
| SCHEMA_MIGRATION         | Backup-Migrationsstand prüfen, genehmigten Migration-Runner derselben Revision nur gegen Ziel anwenden, anschließend Status/Drift prüfen                              | Migration-Inventar vorher/nachher, Exitcodes, keine App bei Fehler                                                  |
| APPLICATION_CONNECTIVITY | Abhängigkeiten, isolierte Worker, Web starten; DB/App/Worker/Storage/MQTT prüfen; Traffic bleibt geschlossen                                                          | Image-Digests, Health-/Readiness-/Build-Info, Workerfortschritt, keine Env-Dumps                                    |
| INTEGRITY_VALIDATION     | Vorab freigegebene Counts/Checksums, FK/Orphans, Tenant-Hierarchie, Attachments, Queue-Zustand und tatsächlichen Commit-Frontier prüfen                               | SQL-Referenzen und bereinigte Ergebnisse, Frontier-/Probe-Journalvergleich                                          |
| BUSINESS_VALIDATION      | Login/Session, Tenant-Isolation/PropertyGrants, API, Reading/Aggregation, Regeln, Worker, Software-MQTT, Attachment/Audit; anschließend stabile Gesundheit beobachten | Einzelprüfungen PASS/FAIL, Business-Zeitpunkt, Stabilitätsbeginn/-ende, Reviewer                                    |
| CLEANUP                  | Nur Run-Ressourcen entfernen oder genehmigt isoliert behalten; temporären Principal widerrufen, Plaintext sicher entfernen, Evidence geschützt halten                 | Cleanup-Inventar, Providerbeleg, Retention-/Owner-/Expiry-Nachweis, Start/Ende, Review                              |

Full-Backup-Befehlsbausteine für den späteren **Linux-Recovery-Host**, nicht jetzt
ausführen. Pfade/Servicealias müssen aus den freigegebenen Befehlsdateien stammen.
Die Shell muss bei Fehlern abbrechen; stdout/stderr nur in geschützte, bereinigte Logs.

```sh
set -euo pipefail
: "${RECOVERY_PGSERVICE:?approved target service required}"
: "${PGSERVICEFILE:?private target service file required}"
: "${PGPASSFILE:?private target passfile required}"
: "${RECOVERY_ARCHIVE:?verified encrypted archive required}"
: "${RECOVERY_IDENTITY_FILE:?approved decryption identity required}"
: "${RECOVERY_DUMP:?new private plaintext path required}"
test ! -e "$RECOVERY_DUMP"
umask 077
sha256sum "$RECOVERY_ARCHIVE"
age --decrypt --identity "$RECOVERY_IDENTITY_FILE" --output "$RECOVERY_DUMP" "$RECOVERY_ARCHIVE"
pg_restore --list "$RECOVERY_DUMP"
psql "service=$RECOVERY_PGSERVICE" -X -v ON_ERROR_STOP=1 -Atc 'SELECT current_database(), current_user, inet_server_addr(), pg_is_in_recovery();'
psql "service=$RECOVERY_PGSERVICE" -X -v ON_ERROR_STOP=1 -Atc "SELECT count(*) FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema');"
# Operator/Reviewer: Identität muss exakt passen; Leere muss belegt sein.
# STOP, bevor dieser nächste mutierende Befehl freigegeben ist:
pg_restore --dbname="service=$RECOVERY_PGSERVICE" --no-owner --no-acl --exit-on-error --single-transaction "$RECOVERY_DUMP"
```

Listing/Hashes sind gegen die freigegebene Version zu prüfen; Exitcode allein genügt
nicht. Kein `--clean`, kein Restore über eine vorhandene DB, kein `createdb`-Fallback.
Schema-Checks im genehmigten Migration-Image: `prisma migrate status`, bei ausdrücklich
genehmigten ausstehenden Migrationen `prisma migrate deploy`, danach erneut Status
und `prisma migrate diff --from-config-datasource --to-schema=prisma/schema.prisma --exit-code`.
Zielverbindung ausschließlich aus geschützter Recovery-Konfiguration. Kein `db push`.
Snapshot/PITR und Attachment-Restore benötigen ihre eigene vom Provider bestätigte
Befehlsdatei; diese Full-Backup-Sequenz darf nicht dafür umgedeutet werden.

Abort bei falscher Identität, fehlender Freigabe, Fensterende, Rechteausweitung,
Secret-/Kundendatenfund, Hash-/WAL-/Restore-/Migrations-/Health-/Businessfehler.
Stoppen, Traffic geschlossen halten, Ziel quarantänisieren, Quelle unverändert
lassen, Fehlerbelege bewahren. Rollback ist keine DB-Rücksetzung und kein Cutover.
Cleanup darf Fehler nicht heilen. Kein automatisches Resume eines teilweise
restaurierten Ziels: `RUNNING`, `ABORTED`, `COMPLETED` blockieren den Start-Preflight.
Nach Abbruch neue leere Zielressource, neue Run-ID und neue Freigaben; historischen
Run nicht auf NOT_EXECUTED zurücksetzen. Cleanup nach Fensterablauf benötigt eine
separate Freigabe; fehlender Cleanup-Beleg verhindert PASS.

## F–G. Tatsächliche RPO-/RTO-Messung

Schema und reine Rechenfunktion stehen in
[recovery-execution-package.mjs](../../scripts/recovery-execution-package.mjs).
UTC-Zeitpunkte sind ISO-8601 mit Millisekunden und `Z`; feinere Commitbelege werden
im Original bewahrt und ihre Präzisionsgrenze in Clock-Uncertainty berücksichtigt.

**RPO:** `incidentReferenceAtUtc` ist die bei T0 erklärte Incident-/Businessreferenz.
`restoredFrontierAtUtc` ist der nach Restore verifizierte letzte **lückenlos**
wiederhergestellte bestätigte Commitstand bis T0. Nicht der jüngste einzelne Datensatz
bei Lücken. Recovery Point Timestamp für die Messung ist dieser Frontier, nicht
Backup-Dateizeit oder Wunsch-PITR-Zeit. Tatsächliches RPO in Sekunden:
`(incidentReferenceAtUtc - restoredFrontierAtUtc) / 1000` bei Millisekundenwerten.
Negative Differenz ist ungültig, wird niemals auf null geklemmt. Keine Messung
bei fehlender Commit-/ACK-Evidence. Bestätigte verlorene Probes als Anzahl und
unabhängig prüfbare Liste erfassen. Quelle: Commit-/Client-ACK-Journal,
Restore-Abfrage, Base-/WAL-/Snapshot-Manifest; alle als Referenz plus SHA-256.

**RTO:** Start ist T0 `incidentReferenceAtUtc` (Incident Declaration), Ende
`businessRestoredAtUtc` erst nach App-, Integritäts-, Business-, Operatorprüfung
und genehmigtem Stabilitätsfenster. `RTO = (Ende - T0) / 1000`. Enthalten sind alle
Warte-/Operator-/Quell-/Zielvalidierungszeiten ab T0, Download/Decrypt/Restore,
Migration, Serviceanlauf und Prüfungen/Stabilität. Provisionierung ab T0 zählt mit;
ein vorab bereitgestelltes Ziel muss als solcher eingeschränkter Scope ausdrücklich
genehmigt sein. Kein Abzug unbequemer Wartezeiten. Cleanup folgt separat nach Ende
der Business-Wiederherstellung, bleibt aber ein zwingendes Abschlussgate.

Separat ausgeben: Vorlauf T0→Restorestart, Restore-Dauer, Post-Restore-Prüfung,
Stabilitätsdauer und Cleanup-Dauer. Die Rechenfunktion prüft Reihenfolge und fehlende
Inputs, liefert keine Acceptance. Maximale Zeitunsicherheit pro Endpunkt wird
konservativ zweimal auf die Dauer aufgeschlagen; Zielvergleich mit dieser oberen
Grenze. Ziele ≤300 s / ≤14400 s bleiben Testziele, keine SLA.

**Tatsächliches Ergebnis dieses vorbereiteten Runs: RPO null, RTO null – nicht gemessen.**
WAL-Protection-Lag-/Startup-Abnahme bleibt gemäß [Messplan](RPO-RTO-PLAN.md) separat.

## H. Evidence je Phase und Abschlussprüfung

Jede Phase enthält Status NOT_RUN/PASS/FAIL/ABORTED, Start/Ende UTC, Operator,
Reviewer und Reviewzeit/-referenz, Source-/Target-ID, Befehlsreferenz und SHA-256,
Exitcode, Logreferenzen mit SHA-256 sowie Providerbelege mit SHA-256. Originalbefehle
liegen in den freigegebenen privaten Befehlsdateien. Für Source/Target/Cleanup sind
Provider-/Inventarbelege zwingend; bereinigte Screenshots ergänzen sie, falls die
Provideroberfläche keinen maschinenlesbaren Nachweis bietet. Screenshots ersetzen
keine Hash-, Commit- oder Zeitmessung. Credentials und personenbezogene Inhalte
gehören nicht in Repository, Logs oder Screenshots.

Der Abschluss verlangt zusätzlich vier getrennte Cleanup-Belege: Ressourcen-Disposition, Principal-Widerruf, Plaintext-Entsorgung und Evidence-Retention. Ohne einen dieser Belege bleibt die Abschlussprüfung BLOCKED.

Vor Ausführung bleiben alle Phasen leer. Während des späteren Laufs jede Revision
unveränderlich im genehmigten Store archivieren; Audit/Hashkette oder unveränderliche
Versionierung durch Betreiber sicherstellen. Dieses Paket ist kein persistenter
RunStore und erzeugt keine Audit-Events für nie ausgeführte Aktionen.

Rein lokale Abschlussprüfung nach einem späteren realen Lauf:

```sh
node scripts/staging-recovery-evidence.mjs "$RECOVERY_PACKAGE"
```

Fehlende/fehlgeschlagene Phasen, Cleanup, Reviewer, Belege, Timeline-Bindings,
verfehlte Ziele oder Fenster führen zu BLOCKED/Exitcode 2. Vollständige Evidence
ergibt nur `COMPLETE_FOR_INDEPENDENT_REVIEW` und berechnete Messungen mit
`acceptance: NOT_ASSESSED`. Echtheit der Artefakte, Providerzustand und vollständige
Loss-Probes muss der unabhängige Reviewer prüfen. Erst Operations Owner und Reviewer
dürfen die Gesamtbewertung ändern. Keine automatische Acceptance-Hochstufung.

## Prüfung vorhandener Werkzeuge und Grenzen

| Bestandteil                                         | Befund                                                                                                                   | Konsequenz für reale Ausführung                                                                                                  |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| backup.ts / restore-verifier.ts                     | Restore nur METERWERK*ENV=test, Loopback und meterwerk_restore*\*; Backup-Zweig kann dagegen echte DB/Offsite ansprechen | Keinen dieser Restore-Commands für Remote-Staging freischalten; keinen Backup-Aufruf in dieser Vorbereitung                      |
| pitr-drill.sh / CI-Drills                           | Synthetische Container, lokale trust-Authentifizierung, ggf. Image-Pull, automatisches Cleanup                           | Nur synthetische Tests; nie Live-Recovery-Rezept oder reale RPO/RTO-Evidence                                                     |
| verify-recovery-evidence.mjs / recovery-evidence.ts | Technische/synthetische Evidence; keine vollständigen operativen Approvals/Timelines                                     | Bleiben historische technische Verifier; v2-Paket für operative Evidence                                                         |
| staging-recovery-preflight.mjs vorher               | Reviewer/Fenster und genaue Rechtebindung fehlten; nur erstes Problem sichtbar                                           | Durch strikt validierten v2-Preflight ersetzt; alte Pläne bleiben BLOCKED                                                        |
| compose.staging\*.yaml / verify-staging-config.mjs  | Feste aktive Staging-Domain, DB und Projekt; NODE_ENV=production ist Buildmodus                                          | Keine unveränderte Verwendung als Recovery-Konfiguration; separater Host und freigegebene private Zielkonfiguration erforderlich |
| smoke-staging.mjs                                   | Default localhost; nur live/ready/build-info, keine vollständige Business-Abnahme                                        | Für späteren genehmigten Lauf explizites privates Ziel setzen; eigene genehmigte Business-/Isolationstests verpflichtend         |
| disaster-recovery.ts / DR-Tests                     | Plattformweite Verwaltung und numerische/synthetische Prüffunktionen, kein Provider-Executor                             | Kein Nachweis realer Staging-Ausführung; vorhandene Testresultate nicht übernehmen                                               |
| Cleanup/Resume                                      | Kein vorhandener allgemeiner realer Recovery-Resume-Runner                                                               | Explizite Cleanup-Freigabe/-Evidence; abgebrochene Läufe nicht automatisch fortsetzen                                            |

Zusätzliche Grenze des lokalen restore-verifier.ts: Die Readiness-URL stammt aus METERWERK_RESTORE_READY_URL und wird dort nicht auf Loopback begrenzt. Deshalb ist auch dieser HTTP-Check kein genehmigter operativer Zielverifier; im realen Paket sind explizites privates Ziel und geprüfte Netzwerkisolation erforderlich. Er wurde in dieser Vorbereitung nicht gegen eine reale URL ausgeführt.

Weitere Quellen: [Backup/Restore](../BACKUP-RESTORE.md), [Disaster Recovery](../DISASTER-RECOVERY.md),
[DR-Drills](../DR-DRILLS.md), [Staging](../STAGING.md), [Staging Demo](../STAGING-DEMO.md).
Die lokalen Tests prüfen Guards, Schema, Berechnung und CLI-Vertrag; sie führen
keine DB-Wiederherstellung aus. **NO EXTERNAL REQUEST. NO RECOVERY EXECUTED.**
