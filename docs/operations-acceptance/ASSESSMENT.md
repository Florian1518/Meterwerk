# Phase 3 – konsolidierte Operational-Acceptance-Bewertung

Stand: 25.11.2026 UTC; lokale Basis 23d2011. Keine externe Nachprüfung.

**HUMAN ON-CALL DRILL RUNNER: LOCALLY VALIDATED**

**HUMAN ON-CALL DRILL RUNNER RESUME: LOCALLY VALIDATED**

**HUMAN EXTERNAL NOTIFICATION / ON-CALL: PASSED** – [Run 4](RUN-4-ACCEPTANCE.md).
Reale Primary-Kette mit Human ACK, Resolve und finalisierter Evidence.
Run 1–3 bleiben negative Operational Findings.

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
| PHASE 3 OPERATIONAL ACCEPTANCE                 | PENDING EXTERNAL VALIDATION                  | Reale Recovery, IAM und operative RPO/RTO offen; Human-Drill PASSED                                                                               |
| CORE ALERTING OPERATIONAL ACCEPTANCE           | PASSED                                       | Ausschließlich automatisierter lokaler providerneutraler HTTP-Receiver-Test                                                                       |
| OPTIONAL PAGERDUTY PROVIDER VALIDATION         | NOT PERFORMED                                | Mock-Vertragstests sind keine Anbieterzustellung; optional, kein allgemeiner Blocker                                                              |
| STAGING RECOVERY PREPARATION                   | READY                                        | Runbook, validate-only Preflight und leere Evidence-Vorlage                                                                                       |
| STAGING RECOVERY EXECUTION                     | BLOCKED – awaiting approved source/principal | Keine reale Staging-Recovery ausgeführt                                                                                                           |
| IAM LEAST PRIVILEGE                            | BLOCKED – awaiting real IONOS ContractUserId | Keine reale Minimalrechtevalidierung                                                                                                              |
| Operational RPO/RTO                            | NOT YET VALIDATED BY REAL RECOVERY EXECUTION | Technische Baselines und Testziele sind keine operative Messung                                                                                   |
| Human external notification / on-call response | PASSED                                       | Run 4: reale Primary-Kette, Resolve, FINALIZED / PASS; kein Backup-PASS                                                                           |
| Hardware Validation                            | PENDING – separat später                     | Keine Hardwaretests; kein Blocker dieser Non-Production-Closure                                                                                   |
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

Priorisierte Arbeitsreihenfolge, keine Evidence-IDs. Alle Closure-Restpunkte sind
**ohne Hardware** abschließbar. Die bisherigen Human-Restpunkte 14–15 sind durch
Run 4 geschlossen; die übrigen Anforderungen sind unten vollständig gebündelt.
Rollen bezeichnen benötigte Verantwortlichkeiten, keine bereits benannten Personen.

| Priorität / Punkt                            | Status  | Blocker                                                  | Extern benötigt                                                                                                                                                                                                                                           | Lokal vorbereitet                                                                                                  | Exakter nächster Operator-Schritt                                                                                                                                                                                                     | Blockiert Closure?    |
| -------------------------------------------- | ------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| P1 IONOS / IAM Least Privilege               | BLOCKED | Echte ContractUserId und Minimalrechte-Evidence fehlen   | Account-Owner bestätigt Identität/Zuordnung; Security-Owner genehmigt befristeten Principal und konkrete Ressourcenrechte                                                                                                                                 | IAM-Gates, Prüfplan, Recovery-Runbook                                                                              | Echte ContractUserId sicher beziehen und zuordnen; für P2-Ressourcen erlaubte source-read/decrypt-/Zielaktionen sowie verweigerte fremde/erweiterte Aktionen am realen Principal prüfen und bereinigt reviewen; kein Admin-Workaround | Ja                    |
| P2 Recovery-Quelle, Ziel, Principal          | BLOCKED | Approved source/principal und isoliertes Ziel fehlen     | Genehmigte Non-Production-Quelle mit Version, Manifest, Hash/Größe, Recovery Point, Entschlüsselungsreferenz; leere Ziel-DB, Storage/Account/Region/Netz, sichere befristete Credentials                                                                  | Runbook, Evidence-Vorlage, validate-only Preflight                                                                 | Owner bestätigen exakte Quell-/Zielreferenzen und Integrität; Full-vs-PITR festlegen (PITR nur mit vollständiger Base-/WAL-Kette), Rechte/Ablauf/Widerruf dokumentieren; aktive Staging-DB nicht überschreiben                        | Ja                    |
| P3 Run-Scope und Freigaben                   | BLOCKED | Run-spezifisches GO fehlt                                | Operations-/Change-Owner: Kandidat/Plan-SHA, Images/Migrationen, verfügbare Services, Lastprofil, UTC/Clock-Verfahren, Operator/Observer, Zeitfenster/Abbruchkontakt, Change/Rollback/Cleanup, Store/Zugriff/Retention ≥90 Tage und unabhängiger Reviewer | A5–A9, Messplan, Runbook und Preflight                                                                             | Vor T0 Messbeginn/-ende, Service-/Business-Smoke und Stabilitätsfenster festlegen; alle Freigaben im Run-Record sammeln, lokal validate-only prüfen und GO protokollieren                                                             | Ja                    |
| P4 Reale Staging Recovery / Restore-Evidence | BLOCKED | Kein realer Lauf; P1–P3 offen                            | Genehmigter Operatorlauf im isolierten Ziel und unabhängiger Review                                                                                                                                                                                       | Restore-/Integritäts-/Migrationsverfahren, DB/App/Worker/Storage/MQTT-Software-Smoke, Evidence-Schema/Negativtests | Nach GO Runbook im genehmigten Fenster ausführen; Quelle unverändert lassen; Integrität, Migration, Business-Smoke, UTC-Timeline, Rohbelegreferenzen, Cleanup/Retention und Reviewerentscheidung erfassen                             | Ja                    |
| P5 RPO Operational Validation                | PENDING | Tatsächlicher Restore-Frontier und Verlustmessung fehlen | Incident-/Commitbezug, bestätigte Probes, reale Restore-Belege und Review                                                                                                                                                                                 | Testziel ≤300 s und Messplan, keine vorbelegten Messwerte                                                          | Im P4-Lauf restaurierten Frontier und verlorene bestätigte Probes erfassen; RPO mit Clock-Uncertainty unabhängig berechnen; im WAL-Scope repräsentative Protection-Lag-/Startup-Evidence prüfen                                       | Ja                    |
| P6 RTO Operational Validation                | PENDING | Keine reale End-to-End-Zeit                              | Genehmigter T0/Endpunkt, vollständige Service-/Business-Wiederherstellung und Review                                                                                                                                                                      | Testziel ≤4 h, UTC-Timeline und Stabilitätskriterien                                                               | Im P4-Lauf T0 bis bestätigte Business-Wiederherstellung inklusive Operator/Stabilität erfassen und unabhängig berechnen; reine Restore-Dauer reicht nicht                                                                             | Ja                    |
| P7 Finale Operational Acceptance             | PENDING | P1–P6 und ausdrückliche Gateentscheidung fehlen          | Operations Owner und unabhängiger Reviewer akzeptieren reale Belege/Findings                                                                                                                                                                              | Matrix, Evidence Index, Run-4-PASS und historische Findings                                                        | Vollständige IAM-/Recovery-/RPO-/RTO-Belege und Run 4 reviewen, Abweichungen entscheiden und Closure ausdrücklich protokollieren; erst dann Gesamtstatus ändern                                                                       | Ja                    |
| Später: Hardware Validation                  | PENDING | Keine reale Geräte-/Feldvalidierung                      | Separater Auftrag, reale Geräte, Testumgebung und Verantwortliche                                                                                                                                                                                         | Software-/Simulatorprüfungen, kein Hardwarebeleg                                                                   | Nach separater Beauftragung Hardware-Testscope und Geräte festlegen und echte Tests ausführen                                                                                                                                         | Nein; separater Scope |

Weitere externe Voraussetzungen aus den Gates sind damit ausdrücklich enthalten:
Kanal-/Receipt-Entscheidung, sichere Schlüsselverfügbarkeit, reale Besetzung,
Zeitmessung, repräsentative Last/Servicegrenzen, Kandidatenabgleich und Evidence-
Aufbewahrung. Fehlende Software im gewählten Kandidaten würde einen separaten
Implementierungsauftrag erfordern; sie wird hier weder als vorhanden behauptet
noch als vermeintlich rein externer Blocker verborgen.

**Keine zusätzlichen Pflichtblocker dieses Scope:** PagerDuty bleibt optional.
Der historische GitHub-Supportfall ist laut Übergabe offen, der fehlende
technische Schedule-Nachweis aber erledigt. P3 muss ausdrücklich festhalten, ob Dauertaktung zum beanspruchten Scope gehört; falls ja, sind reale Schedule-/Laufzeitbelege vor P7 nötig (bedingter Closure-Blocker, lokal nur technische Schedule-Evidence vorbereitet). Nächster Operator-Schritt: Operations Owner legt den Messzeitraum fest und lässt reale Laufbelege reviewen. Verlässliche Dauertaktung ist
weiterhin unbewiesen und muss für einen beanspruchten Betriebs-Scope bewertet
werden; ein Support-Ticket-Abschluss ist kein Ersatz für diese Messung.
Production, Hardware, vertragliche SLA und der separate kompromittierte-Host-
Drill sind keine Voraussetzung für die hier begrenzte Non-Production-Abnahme.

## Abschlussreihenfolge

P1/P2 konkretisieren, P3 freigeben, P4 ausführen und P5/P6 am selben realen
Lauf messen und reviewen. Danach P7 entscheiden. Human-On-Call ist für den
Primary-Pfad PASSED. Hardware bleibt separat. Lokale Prüfungen: [VALIDATION](VALIDATION.md).

## Recovery-Ausführungspaket (25.11.2026)

[Execution Package](RECOVERY-EXECUTION-PACKAGE.md) und [Run-State](staging-recovery-run-state.json) konkretisieren P1–P6: strikter Offline-Preflight, planhashgebundene Freigaben, Reviewer/Fenster/Cleanup, Evidence- und Messprüfung. Alle realen IDs/Freigaben fehlen weiterhin; Statuswerte unverändert. Providerverfahren, geprüfte Zielkonfiguration und gehashte Befehlsdateien sind konkret benannte externe Operatorinputs. Kein realer Executor oder automatisches Resume wird behauptet.
