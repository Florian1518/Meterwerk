# Phase 3 – konsolidierte Operational-Acceptance-Bewertung

## Ergänzung 13.11.2026 UTC: lokale Runner-Fähigkeit

**HUMAN ON-CALL DRILL RUNNER: LOCALLY VALIDATED**

**HUMAN ON-CALL DRILL RUNNER RESUME: LOCALLY VALIDATED**

Providerneutraler Ablauf mit bestehendem Watchdog-Envelope/Audit, erweitertem
lokalem Receiver und explizit synthetischer ACK ist implementiert und offline
geprüft. [Ausführung und Grenzen](HUMAN-ON-CALL-EXECUTION.md),
[Prüfergebnisse](VALIDATION.md), [Evidence](EVIDENCE-INDEX.md).
Dies ist Software capability plus local synthetic validation, kein real external
human drill. Externer Versand ist in dieser Version nicht implementiert/freigeschaltet.
Keine Änderung der folgenden verbindlichen Gesamtstatuswerte oder Restpunkte.

HUMAN EXTERNAL NOTIFICATION / ON-CALL: PENDING REAL HUMAN DRILL

IAM LEAST PRIVILEGE: BLOCKED – awaiting real IONOS ContractUserId

STAGING RECOVERY EXECUTION: BLOCKED – awaiting approved source/principal

PHASE 3 OPERATIONAL ACCEPTANCE: PENDING EXTERNAL VALIDATION

Stand: 12.11.2026, Berichtszeitzone UTC. Bewertete lokale Ausgangsbasis:
`628a7257877385f69abbdd6b413aa7c5565176a9`, Branch
`docs/phase-3-operational-acceptance-plan`. Keine externe Nachprüfung in dieser
Konsolidierung. Historische externe Belege werden ausschließlich aus den
versionierten Quellen gelesen.

Dieses Dokument ist die verbindliche aktuelle Gesamtbewertung und die einzige
verbindliche externe Restpunktliste für den Recovery-/WAL-/Alert-Scope.
Die [technische Matrix](../acceptance/PHASE-3-FINAL-ACCEPTANCE.md) bewahrt die
abgeschlossene technische Abnahme und ihre historischen Messgrenzen.
Der [Evidence Index](EVIDENCE-INDEX.md) ordnet jeden Nachweis seinem Scope zu.
Runbooks, Gates und Vorlagen konkretisieren die Ausführung; sie erteilen keine
Freigabe und führen keine zusätzliche Restpunktliste.

## Verbindlicher Gesamtstatus

| Control / Acceptance Item                      | Status                                       | Aussagegrenze                                                                                                                                     |
| ---------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| PHASE 3 TECHNICAL ACCEPTANCE                   | CLOSED                                       | Akzeptierte technische Baseline; 13 PASSED / 0 PARTIAL / 3 PENDING / 2 BLOCKED in der historischen gemischten Matrix, kein operativer Gesamt-PASS |
| PHASE 3 OPERATIONAL PREPARATION                | READY                                        | Dokumente, lokale Guards und Vorlagen vorbereitet; run-spezifische Freigaben weiterhin offen                                                      |
| PHASE 3 OPERATIONAL ACCEPTANCE                 | PENDING EXTERNAL VALIDATION                  | Reale Recovery, IAM und menschlicher externer Drill nicht abgenommen                                                                              |
| CORE ALERTING OPERATIONAL ACCEPTANCE           | PASSED                                       | Ausschließlich automatisierter lokaler providerneutraler HTTP-Receiver-Test                                                                       |
| OPTIONAL PAGERDUTY PROVIDER VALIDATION         | NOT PERFORMED                                | Mock-Vertragstests sind keine Anbieterzustellung; optional, kein allgemeiner Blocker                                                              |
| STAGING RECOVERY PREPARATION                   | READY                                        | Runbook, validate-only Preflight und leere Evidence-Vorlage                                                                                       |
| STAGING RECOVERY EXECUTION                     | BLOCKED – awaiting approved source/principal | Keine reale Staging-Recovery ausgeführt                                                                                                           |
| IAM LEAST PRIVILEGE                            | BLOCKED – awaiting real IONOS ContractUserId | Keine reale Minimalrechtevalidierung                                                                                                              |
| Operational RPO/RTO                            | NOT YET VALIDATED BY REAL RECOVERY EXECUTION | Technische Baselines und Testziele sind keine operative Messung                                                                                   |
| Human external notification / on-call response | PENDING REAL HUMAN DRILL                     | Historische menschliche ACK im synthetischen lokalen Drill ersetzt keine externe Alarmierung                                                      |
| Vertragliche SLA-Abnahme                       | NOT ASSESSED                                 | Keine Vertragswerte geliefert oder abgenommen                                                                                                     |

RPO ≤300 s und RTO ≤4 h sind übergebene freigegebene **Testziele**. Sie sind
weder Messwerte noch Ausführungsfreigaben. Der kompromittierte-Host-Fall ≤8 h
bleibt ein separater Vorschlag. Mindestens 90 Tage Evidence-Retention ist ein
Betreiberziel; Store, Zugriff und Löschung müssen genehmigt werden.

## Prüfumfang und bereinigte Aussagen

Analysiert wurden alle Dateien des Operations-Acceptance-Pakets einschließlich
beider JSON-Vorlagen, die finale technische Matrix und deren E1–E10-Register,
Metadaten, Quelleninventar und archivierte Reports, beide Watchdog-Berichte,
README, Dokumentationsindex, Architektur, RC7-Readiness, Known Limitations,
Disaster Recovery, DR-Drills, Backup/Restore, Recovery-Runbook, Monitoring,
Operations, Operations-Procedures und Staging-Anleitungen. Die ältere
Gateway-Transport-Phase und andere Produktphasen bleiben außerhalb dieser Abnahme.

- Die überholte Formulierung „formal nach Review abschließbar“ wird durch
  `PHASE 3 TECHNICAL ACCEPTANCE: CLOSED` ersetzt. Ein weiterer technischer
  Abschluss ist kein Restpunkt.
- Die frühere nächste Aufgabe „Plan erstellen“ ist erledigte Vorbereitung.
  Nächster Schritt sind konkrete Betreiberinputs und Freigaben.
- E10 belegt eine reale menschliche ACK **innerhalb eines synthetischen lokalen
  Drills**. Weder externe Zustellung noch repräsentativer On-call sind belegt.
- E4/E5 enthalten historische reale IONOS-Objektoperationen mit synthetischer
  Last. Das ist weder externe Alert-Provider-Validierung noch IAM-Minimalrechte-
  oder reale Staging-Recovery-Evidence. Historische Quellen bleiben unverändert.
- Schema und Vorlage unterscheiden jetzt die zwei vorbelegten Testziele von
  weiterhin leeren Messungen und fehlenden run-spezifischen Approvals.
- Staging dokumentiert Full Backup mit Planungsziel 24 h und bislang kein PITR.
  Das erfüllt nicht automatisch das 300-s-Testziel. Vor Ausführung muss die
  genehmigte Quelle den geforderten Recovery Point tatsächlich ermöglichen;
  ohne belegte Base-/WAL-Kette kein PITR-Claim. Ein Full-Restore-PASS ersetzt
  keine kontinuierliche WAL-/Protection-Lag-Abnahme des Messplans.
- `READY` bezeichnet Vorbereitung. `READY FOR APPROVAL` beim Messplan bezeichnet
  die noch erforderliche konkrete Scope-Freigabe; beides ist kein Execution-GO.

## Remaining External Blockers – verbindliche Restpunktliste

Die folgenden Nummern sind Arbeitsreihenfolge, **keine Evidence-IDs**. Sämtliche
Punkte sind offen; kein lokaler Test kann sie schließen. Zuständigkeiten sind
benötigte Rollen, keine Behauptung bereits benannter Personen.

| Nr. | Extern erforderlicher Punkt                                | Benötigter Abschlussbeleg / zuständige Rolle                                                                                                                                                                                                                                                                                  |
| --- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Echte IONOS ContractUserId                                 | Provider-/Account-Owner bestätigt reale Identität und deren Zuordnung; keine Ersatz-ID                                                                                                                                                                                                                                        |
| 2   | IAM Least Privilege validieren                             | Security-/Provider-Owner prüft erlaubte Quell-/Zielaktionen und verweigerte fremde/erweiterte Aktionen am realen Principal; bereinigte Evidence und Review                                                                                                                                                                    |
| 3   | Approved non-production recovery source                    | Daten-/Storage-Owner genehmigt exaktes Backup, unveränderliche Version, Recovery Point, Manifest, Hash/Größe, Integrität und sichere Entschlüsselungsreferenz; keine Kundendaten; WAL nur mit vollständigem Nachweis                                                                                                          |
| 4   | Isolated recovery target                                   | Betreiber genehmigt getrennte leere DB, Storage, Account/Region, Netzwerkisolation und erforderliche Service-Ressourcen; keine aktive Staging-DB überschreiben                                                                                                                                                                |
| 5   | Time-limited approved principal                            | Benannter, befristeter Principal mit source-read/decrypt und zielbeschränkten Rechten, autorisierte sichere Credential-Bereitstellung sowie Ablauf/Widerruf; kein Admin-Workaround                                                                                                                                            |
| 6   | Repräsentativen Run-Scope und Artefakte genehmigen         | Operations Owner bestätigt Code-/Plan-SHA, unveränderliche Images/Migrationen, tatsächliche Verfügbarkeit benötigter Komponenten, Lastprofil, Quelle/Full-vs-PITR, Messgrenzen, UTC-/Clock-Verfahren, Service-/Business-Prüfungen und Stabilitätsfenster (A5–A7); technische Branch-Evidence beweist keine Zielbereitstellung |
| 7   | Change Approval                                            | Change Owner genehmigt konkreten Run, Zeitfenster, Operator/Observer, Abbruchkontakt und Ausführungsauftrag (A6/A9)                                                                                                                                                                                                           |
| 8   | Rollback Approval                                          | Verantwortlicher bestätigt Stop-/Quarantäne-/Traffic-geschlossen-Verfahren und Rückkehrbedingungen; kein impliziter DB-Rollback                                                                                                                                                                                               |
| 9   | Cleanup Approval                                           | Ressourcenliste, Lösch-/Aufbewahrungsentscheidung, Verantwortlicher und Ablauf; Quelle bleibt unangetastet                                                                                                                                                                                                                    |
| 10  | Evidence-Aufbewahrung und unabhängigen Reviewer bestätigen | Genehmigter Store, Zugriffsrollen, Retention/Löschregel und benannter Reviewer (A8/A9); keine Secrets im Repository                                                                                                                                                                                                           |
| 11  | Reale Staging Recovery ausführen und prüfen                | Genehmigter Operatorlauf mit Integrität, Migration, DB/App/Worker/Storage/MQTT-Software-Smoke, Businessvalidierung, Timeline und Cleanup-/Retention-Nachweis                                                                                                                                                                  |
| 12  | Reale RPO-Messung und Review                               | Incident-/Commitbezug, wiederhergestellter Frontier und verlorene bestätigte Probes; für WAL-Scope zusätzlich repräsentative Protection-Lag-/Startup-Beobachtung gemäß Messplan; kein synthetischer Timing-Ersatz                                                                                                             |
| 13  | Reale RTO-Messung und Review                               | Vorab genehmigter Start bis vollständige Service-/Business-Wiederherstellung einschließlich Operator und Stabilität; keine reine Restore-Dauer                                                                                                                                                                                |
| 14  | Externen Human-Drill vorbereiten und autorisieren          | Betreiber benennt Kanal, Receipt-Verfahren, sichere Zugangsreferenzen, Operator/Backup, unabhängigen Observer, Ziele, Zeitfenster und Versandauftrag (A1–A5/A8/A9); tatsächlichen Kandidaten und Kanalfähigkeit prüfen                                                                                                        |
| 15  | Human External Notification / On-Call Drill ausführen      | Verifizierter externer Receipt, authentifizierte Person mit Seen/ACK, Diagnose/Reparatur und zwei Healthy-Beobachtungen; ACK lässt Health unverändert; unabhängiger Review                                                                                                                                                    |
| 16  | Finale Operational Acceptance durch Verantwortliche        | Reviewer/Operations Owner akzeptieren vollständige reale Evidence und Findings im genehmigten Scope; getrennte Gateentscheidungen, keine automatisierte Hochstufung                                                                                                                                                           |

Weitere externe Voraussetzungen aus den Gates sind damit ausdrücklich enthalten:
Kanal-/Receipt-Entscheidung, sichere Schlüsselverfügbarkeit, reale Besetzung,
Zeitmessung, repräsentative Last/Servicegrenzen, Kandidatenabgleich und Evidence-
Aufbewahrung. Fehlende Software im gewählten Kandidaten würde einen separaten
Implementierungsauftrag erfordern; sie wird hier weder als vorhanden behauptet
noch als vermeintlich rein externer Blocker verborgen.

**Keine zusätzlichen Pflichtblocker dieses Scope:** PagerDuty bleibt optional.
Der historische GitHub-Supportfall ist laut Übergabe offen, der fehlende
technische Schedule-Nachweis aber erledigt. Verlässliche Dauertaktung ist
weiterhin unbewiesen und muss für einen beanspruchten Betriebs-Scope bewertet
werden; ein Support-Ticket-Abschluss ist kein Ersatz für diese Messung.
Production, Hardware, vertragliche SLA und der separate kompromittierte-Host-
Drill sind keine Voraussetzung für die hier begrenzte Non-Production-Abnahme.

## Empfohlene Abschlussreihenfolge

Die Human-Drill-Restpunkte 14–16 sind in der
[Ausführungskarte](HUMAN-ON-CALL-EXECUTION.md) konkretisiert: einschließlich
verpflichtendem externem Resolve, menschlicher Resolve-Bestätigung und
Incident-/Duplikatprüfung. Dies ist zusätzliche operator preparation;
die oben genannten Statuswerte und fehlenden realen Nachweise bleiben unverändert.

1. Identität und IAM-Prüfplan klären; Quelle/Ziel und Rechteumfang gemeinsam
   festlegen; realen befristeten Principal prüfen (1–5). Rechteprüfung hängt
   von den konkreten Ressourcen ab, nicht nur von einer ContractUserId.
2. Run-Scope, Artefakte, Messverfahren, Betreiberrollen und Evidence-Store
   festlegen; Change, Rollback und Cleanup genehmigen (6–10). Lokaler Preflight
   unterstützt den Review, ersetzt keine der Freigaben.
3. Im genehmigten Fenster reale Recovery durchführen; RPO/RTO während des Runs
   erfassen, anschließend unabhängig berechnen und prüfen (11–13). Fehlversuche
   erhalten, Cleanup dokumentieren; Zielverfehlung bleibt FAILED.
4. Separaten externen Human-Drill genehmigen und durchführen (14–15). Seine
   Vorbereitung kann parallel zu 1–10 erfolgen; technisch hängt der isolierte
   Heartbeat-Drill nicht von DB-Recovery oder IONOS ab. Die Reihenfolge hier
   bündelt die Abschlussprüfung, erfindet aber keine Architekturabhängigkeit.
5. Alle realen Gates und Findings unabhängig prüfen und operative Abnahme
   ausdrücklich erklären (16). Erst dann den Gesamtstatus ändern; technische
   Baseline und historische Fehler bleiben erhalten.

Lokale Prüfung dieser Konsolidierung wird im [Prüfbericht](VALIDATION.md)
festgehalten. Sie erzeugt keine externe oder menschliche operative Evidence.
