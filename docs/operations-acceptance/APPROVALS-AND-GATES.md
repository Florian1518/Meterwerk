# Freigaben, Zielvorschläge und Go/No-Go

Aktueller Status und einzige externe Restpunktliste: [Gesamtbewertung](ASSESSMENT.md). Nachweisklassifizierung: [Evidence Index](EVIDENCE-INDEX.md).

[Paket](README.md) · [Drill](ON-CALL-DRILL.md) · [Messplan](RPO-RTO-PLAN.md)

Der automatisierte Core-Alerting-Test ist **PASSED** und benötigt weder einen PagerDuty-Account noch einen externen Credential. Externe Freigaben gelten für IAM-/Principal-Validierung, reale Recovery/RPO/RTO und den repräsentativen Menschen-/On-call-Drill. Die folgenden Gates konkretisieren die zentrale Restpunktliste. Die abgeschlossene Phase-3 Technical Acceptance bleibt unverändert.

## Freigaben nach Scope

| ID  | Entscheidung / benötigte Angaben                                                                        | Status                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| A1  | Provider-/Kanal-/Service- und Receipt-Semantik für den menschlichen External Drill                      | PENDING; PagerDuty optional, kein Anbieter vorgegeben                                          |
| A2  | Realer Operator/Backup, Versandauftrag, Bereitschaftsbedingungen, Abbruchkontakt                        | PENDING; nicht für Core-Test erforderlich                                                      |
| A3  | Falls externer Kanal gewählt: sichere Credential-Referenz, Berechtigungen, Callback-/Readback-Verfahren | PENDING nur für gewählten externen Provider; kein Credential für Core-Test                     |
| A4  | Isolierter Heartbeat/Observer, Zeitsynchronisation, SHAs und Zeitfenster des menschlichen Drills        | PENDING                                                                                        |
| A5  | Drillziele, Fehlergrenzen, Rollen und Evidence-Aufbewahrung                                             | RPO ≤300 s / RTO ≤4 h Testziele freigegeben; menschlicher Response- und übrige Teilziele offen |
| A6  | RPO/RTO-Quelle, Recovery-Ziel, Profil/Last, externe Persistenzquelle und Berechtigung                   | PENDING; IAM-/Staging-Blocker gelten weiter                                                    |
| A7  | Service-Abhängigkeiten, Operational-RTO-Start und Geschäftsvalidierung                                  | PENDING                                                                                        |
| A8  | Evidence-Store, Zugriffsrollen, mindestens 90 Tage Retention, Reviewer                                  | PENDING; Retentionziel gilt, Store/Freigabe offen                                              |
| A9  | Run-spezifische Review und Ausführungsfreigabe                                                          | PENDING für künftige menschliche/RPO/RTO-Runs; Core-Test automatisiert                         |

IAM Least Privilege bleibt **BLOCKED pending real IONOS ContractUserId**. Staging Recovery bleibt **BLOCKED pending approved source/principal**. Kein Workaround oder Zugriffsumfang wird durch diese Alerting-Abnahme erweitert.

Für den automatisierten Core-Pfad ist der lokale HTTP-Receiver eine explizite Testsenke; daher sind Providerkonto, Credential, externe Zustellung und A1–A9 keine Gates. Für menschlichen On-call sind A1–A5, A8–A9 nötig. RPO/RTO benötigen A6–A9 und eine autorisierte, repräsentative Testumgebung. IAM und Staging dürfen nicht umgangen werden.

## Zielwerte

| ID  | Metrik / Parameter                        | Wert                        | Geltung                                                                                  |
| --- | ----------------------------------------- | --------------------------- | ---------------------------------------------------------------------------------------- |
| T1  | Separater Observer-Poll / stale threshold | 60 s / 900 s vorgeschlagen  | Nicht Bestandteil des bestehenden Watchdog-Schedules; vor menschlichem Drill freizugeben |
| T2  | First observable failure → detection      | ≤120 s vorgeschlagen        | Kein akzeptiertes On-call-Ziel                                                           |
| T3  | Detection → external receipt              | ≤120 s vorgeschlagen        | Bis verifiziertem externen Receipt, kein HTTP-Annahmeziel                                |
| T4  | Receipt → echte Human ACK                 | ≤300 s vorgeschlagen        | Realer Bereitschaftslauf erforderlich                                                    |
| T5  | ACK → recovery start                      | ≤300 s vorgeschlagen        | Menschlicher Drill                                                                       |
| T6  | Recovery start → heartbeat healthy        | ≤180 s vorgeschlagen        | Zwei frische Beobachtungen; kein Service-RTO                                             |
| T7  | Operational RPO Testziel                  | ≤300 s freigegeben          | Testziel, kein Vertrags-/SLA-Ziel                                                        |
| T8  | Operational RTO Testziel                  | ≤4 h freigegeben            | Testziel, kein Vertrags-/SLA-Ziel                                                        |
| T9  | RTO kompromittierter Host                 | ≤8 h vorgeschlagen          | Separater Scope, keine Freigabe behauptet                                                |
| T10 | Clock uncertainty / stability             | ≤1 s / 5 min vorgeschlagen  | Run-spezifische Genehmigung offen                                                        |
| T11 | Evidence retention                        | mindestens 90 Tage als Ziel | Store/Zugriffs- und Löschfreigabe offen                                                  |

Vertragliche RPO/RTO-Zahlen sind **NOT PROVIDED** und werden nicht aus diesen Testzielen abgeleitet.

## Acceptance-Gates

| Gate                             | Nachweis                                                                                                               | Status/Ausgang                                                            |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| G0 Core Scope                    | Synthetic-only Fixture, dedizierter Receiver, kein externes Ziel                                                       | In automatisiertem Test erfüllt                                           |
| G1 Core Isolation                | Fehler-Injektion nur in synthetischem Test; vorhandener Watchdog-/Receiverpfad                                         | In automatisiertem Test erfüllt                                           |
| G2 Payload Safety                | Geschlossenes Payload, klassifizierter Zustand, UTC, Incident-Key, Severity/Priority, Redaction                        | In automatisiertem Test erfüllt                                           |
| N1 Core Dispatch/Receipt         | Trigger und Resolve werden über HTTP zugestellt und korreliertes Receiver-Receipt geprüft                              | PASSED                                                                    |
| N1-F Transportfehler             | HTTP failure/timeout schlägt geschlossen fehl und wird als `NOTIFICATION_DELIVERY_FAILED` auditiert; kein ALERT-Erfolg | PASSED; aktueller Pfad unternimmt genau einen Versuch, keine Retry-Policy |
| N2 Providerneutral human receipt | Reale externe Route und menschlicher Empfang                                                                           | PENDING; nicht nötig für Core Alerting PASS                               |
| N3 Correlation                   | Derselbe Incident-/Dedup-Key durch Trigger und Resolve; Environment/Classification stimmen                             | In automatisiertem Test erfüllt                                           |
| H1–H4 Human Response             | Authentifizierter Mensch, Seen/ACK, Diagnose, Recovery; ACK löscht Health nicht                                        | PENDING bis echter Drill                                                  |
| P1 Operational RPO               | Repräsentative Bedingungen, vorab freigegebenes Testziel und unabhängig prüfbare Evidence                              | PENDING bis Messlauf                                                      |
| R1 Operational RTO               | Genehmigter Startpunkt bis vollständige Service-/App-/Business-Readiness                                               | PENDING bis Messlauf                                                      |
| C1 Review                        | Vollständige Evidence, Fehlerhistorie und unabhängiger Review je späterem Run                                          | PENDING je Run                                                            |

Core Alerting kann PASS sein, während externe menschliche Reaktion sowie RPO/RTO offen bleiben. PagerDuty Provider Validation wird separat als `NOT PERFORMED` geführt und ist kein Core-Gate. Ein belegter Fehler bleibt FAILED; nicht ausgeführte/fehlende externe Evidence wird nicht als bestanden behauptet.

## Konkrete Gates für den Human-Drill

Die [Ausführungskarte](HUMAN-ON-CALL-EXECUTION.md) konkretisiert A1–A5/A8–A9:
vor GO tatsächlichen Kanal, Empfänger/Backup, Versandauftrag für Trigger und
Resolve, Eskalations-/Abbruchweg, UTC-Fenster, numerische Fristen, unabhängigen
Observer/Reviewer und Evidence-Aufbewahrung genehmigen. Fehlende Kanalfähigkeit
oder konkrete Bedienfolge ist NO-GO. Externer Resolve mit Human-Bestätigung und
Nachweis genau eines Incidents ist Pflicht; der lokale N3-PASS ersetzt ihn nicht.
Die zwölf HC-Gates im [Ergänzungsvertrag](HUMAN-ON-CALL-EVIDENCE.md) bleiben bis
zur realen Ausführung PENDING/BLOCKED. Keine Freigabe oder SLA wird behauptet.
