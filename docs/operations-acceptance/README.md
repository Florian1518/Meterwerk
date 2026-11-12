# Operatives Abnahmepaket – Non-Production

Planstand: 12.11.2026. Referenz: Master
`edb5a614dbe11adfa1de49ec1a42d6cf6c5f6f1c`. Zeitangaben und Berichte: UTC.

**Phase 3 Technical Acceptance: PASSED WITH EXTERNAL OPERATIONAL BLOCKERS.**
Die [technische Abnahme](../acceptance/PHASE-3-FINAL-ACCEPTANCE.md) ist formal
geschlossen: **13 PASSED, 0 PARTIAL, 3 PENDING, 2 BLOCKED**. Dieses Paket öffnet
keinen technischen Nachweis erneut und verändert keine bestehende Evidence.
Die drei operativen Abnahmen bleiben PENDING. Dieses Dokument ist ein Plan,
keine Ausführungsfreigabe und keine vertragliche SLA-Zusage.

## Lieferumfang

1. [Notification-Architektur und Integrationsvertrag](NOTIFICATION-ARCHITECTURE.md).
2. [Externer Notification- und menschlicher On-call-Drill](ON-CALL-DRILL.md).
3. [Operative RPO- und RTO-Messpläne](RPO-RTO-PLAN.md).
4. [Go/No-Go, Ziele und benötigte Freigaben](APPROVALS-AND-GATES.md).
5. [Normatives Evidence-Schema](EVIDENCE-SCHEMA.md) und
   [leere Erfassungsvorlage](evidence-template.json).

Alle vorgeschlagenen Werte sind vorab zu genehmigen. `null`, leere Listen und
`NOT_EXECUTED` in der Vorlage sind bewusst fehlende Evidence, niemals ein
Ergebnis mit Wert null Sekunden. Es existiert noch keine ausführbare externe
Integration für dieses Paket.

## Finale Statusmatrix dieses Planungsschritts

| Bereich                                              | Status                                    | Verbleibende Voraussetzung                                                                                     |
| ---------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Geschlossene technische Phase 3                      | PASSED WITH EXTERNAL OPERATIONAL BLOCKERS | Unverändert; ausschließlich akzeptierter Scope                                                                 |
| External Notification / On-call Drill – Verfahren    | READY FOR APPROVAL                        | Provider, Kanal, Betreiberrollen, Zeitfenster, Ziele, Retention und Scope genehmigen                           |
| External Notification / On-call Drill – Ausführung   | BLOCKED ON PROVIDER APPROVAL              | Außerdem separaten Adapter/Observer implementieren und prüfen; keine bestehende Betriebsbereitschaft behauptet |
| Operational RPO/RTO Plan                             | READY FOR APPROVAL                        | Repräsentative isolierte Umgebung, Last, Messgrenzen und Ziele genehmigen                                      |
| Operational/SLA RPO/RTO                              | PENDING                                   | Kein entsprechender operativer Messlauf ausgeführt                                                             |
| Operational/SLA Alert Response                       | PENDING                                   | Keine repräsentative externe Reaktionskette ausgeführt                                                         |
| Representative external Notification / On-call drill | PENDING                                   | Reale Zustellung und echte Bereitschaftsreaktion fehlen                                                        |
| IAM Least Privilege                                  | BLOCKED                                   | Realer IONOS ContractUserId; kein Workaround                                                                   |
| Staging Recovery                                     | BLOCKED                                   | Genehmigte Quelle und Principal; kein Workaround                                                               |
| Vertragliche SLA-Abnahme                             | NOT ASSESSED                              | Kein Vertrag, keine Vertragszahlen im Auftrag                                                                  |

## Konkreter nächster Betreiberauftrag

Der Betreiber füllt die für den Scope geltenden Freigaben aus (On-call:
A1–A5, A8–A9; RPO/RTO zusätzlich A6–A7): vorhandenen genehmigten
Provider oder eine ausdrücklich zu genehmigende Option benennen, Non-Production-
Service/Kanal und Empfängerreferenz festlegen, Primary/Backup/Beobachter benennen,
Zeitfenster und Ziele bestätigen oder ändern sowie Scope und Evidence-Aufbewahrung
freigeben. Nur die Referenz auf eine spätere sichere Credential-Bereitstellung
angeben; keine Zugangsdaten in dieses Dokument, Tickets oder Chat kopieren.

Danach folgt ein eigener, geprüfter Implementierungsauftrag für den separaten
Observer und Provider-Adapter. Erst nach erfolgreicher Prüfung und explizitem
Versand-/Drillauftrag darf der einmalige STALE_PIPELINE-Drill starten. Die
RPO/RTO-Umgebung benötigt eine eigene Freigabe; der erste Benachrichtigungsdrill
beweist weder Datenverlustfreiheit noch vollständige Servicewiederherstellung.

## Unveränderte Grenzen

Keine Änderung an Production, Kundendaten, Hardware, IAM-/Bucket-Policies,
Credentials, ContractUserId, Staging Recovery, akzeptierter Implementierung,
Watchdog-Cron oder vorhandener IONOS-Evidence. Es werden weder ein Providerkonto
angelegt noch Secrets gesucht, geprüft oder erzeugt. Vorhandene, nicht zum
Auftrag gehörende Änderungen im Haupt-Checkout bleiben unangetastet.

## Validierung dieses Planungspakets

Dokumentationslinks (117 Markdown-Dateien), Dokumentationsvalidierung
(13 erforderliche Guides), Prettier für sämtliche geänderten Markdown-/JSON-
Dateien, Secret-Scan (0 Findings) und Git-Whitespace-Prüfung bestanden.
Die Konsistenzprüfung bestätigt sechs Planungsdokumente, eine unausgefüllte
Evidence-Vorlage, zehn Pflichtzeitpunkte, sieben Hauptmetriken, unveränderte
technische Baseline/Statuszahlen sowie keine Änderungen an Runtime, Workflows
oder bestehender Acceptance-Evidence. Sie ersetzt keinen künftigen ausführbaren
Provider-/Evidence-Validator. Keine externe Nachricht und kein operativer
Messlauf wurden ausgeführt. App-/DB-Tests sind für diesen Dokumentationsdiff
nicht neu ausgeführt worden.
