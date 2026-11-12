# Freigaben, Zielvorschläge und Go/No-Go

[Paket](README.md) · [Drill](ON-CALL-DRILL.md) · [Messplan](RPO-RTO-PLAN.md)

**Aktuell NO-GO für externe Ausführung.** PagerDuty Events API v2 ist für
Non-Production freigegeben; ein dedizierter PagerDuty-Service und dessen
GitHub-Repository-Secret `PAGERDUTY_ROUTING_KEY` sind noch nicht bereitgestellt.
Übrige Rollen-, Scope- und Implementierungsfreigaben bleiben erforderlich.
Die geschlossene technische Abnahme bleibt unverändert.

## Freigabematrix

Jede Entscheidung benötigt benannte Person, UTC-Datum, unveränderliche
Freigabereferenz und den genau genehmigten Plan-/Kandidatenstand. Alle Felder
sind derzeit offen; Rollen sind Vorschläge, keine behauptete Beauftragung.

| ID  | Entscheidung / benötigte Angaben                                                                                                         | Vorgeschlagener Entscheider                  | Aktuell                                                                          |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------- |
| A1  | Provider, Region/Plan, dedizierter Non-Production-Service und Kanal; Receipt-Semantik, authentifizierte ACK-/Read-Evidence               | Operations Owner / Provider Owner            | PagerDuty Events API v2 / Non-Production approved; service and route PENDING     |
| A2  | Expliziter Versandauftrag: Primary/Backup-Empfängerreferenzen, erlaubte Eskalation, Endgeräte, Abbruchkontakt                            | Operations Owner und teilnehmende Operatoren | PENDING                                                                          |
| A3  | Sicherer Credential-Scope und Provisionierungsverantwortlicher, Allowlist, Callback-/Readback-Verfahren, Berechtigungen                  | Security / Provider Owner                    | PENDING; Repository Secret `PAGERDUTY_ROUTING_KEY` required; no secret read      |
| A4  | Isolierte Quelle/Heartbeat, Observer-Host, Zeitsynchronisation, Plan-/Adapter-/Deployment-SHAs, Start-/Endfenster                        | Platform Operator / Drill Lead               | PENDING                                                                          |
| A5  | Ziele unten, Fehlergrenzen, Rollentrennung und realistische On-call-Bedingungen                                                          | Operations Owner                             | RPO ≤300 s and RTO ≤4 h approved as drill test targets only; other gates PENDING |
| A6  | RPO/RTO-Quelle und frisches Ziel, externer Speicher/Principal, Datengröße/Lastprofil, Schlüsselzugriffsverfahren und Restoreberechtigung | Daten-/Platform Owner                        | PENDING; IAM/Staging-Blocker bleiben bindend                                     |
| A7  | Scope aller Serviceabhängigkeiten, Incident-Startpunkt, Geschäftsablauf und Stabilitätskriterium                                         | Service Owner                                | PENDING                                                                          |
| A8  | Evidence-Store, Zugriffsrollen, Retention/Löschfreigabe, redigierte Providerbelege, unabhängiger Reviewer                                | Security / Evidence Owner                    | PENDING                                                                          |
| A9  | Separater Implementierungs-/Testauftrag, bestandene Adapter-/Observer-Prüfung, danach konkrete einmalige Ausführungsfreigabe             | Engineering Reviewer / Drill Lead            | PENDING                                                                          |

Eine Providerfreigabe allein ist kein GO. Kein Operator muss Credentials in
Git/Chat offenlegen; erforderlich ist die nicht geheime Referenz auf die
genehmigte sichere Bereitstellung. Bestehende IONOS-Admin-Zugänge werden nicht
ersatzweise benutzt. IAM Least Privilege bleibt **BLOCKED pending real IONOS
ContractUserId**, Staging Recovery **BLOCKED pending approved source/principal**.

Freigaben sind scopegebunden: Der erste reine Heartbeat-/On-call-Drill benötigt
A1–A5 sowie A8–A9, aber weder IONOS noch Staging. Die getrennten IAM-/Staging-
Blocker werden deshalb nicht künstlich zu Voraussetzungen dieses Drills.
A6–A7 sind für operative RPO/RTO-Läufe zusätzlich erforderlich; A1–A3 dort nur,
wenn der genehmigte Messscope auch externe Benachrichtigung enthält. Nicht
anwendbare Freigaben ausdrücklich mit Scopebegründung im Review ausschließen;
keine fehlende erforderliche Freigabe durch Nichtanwendbarkeit ersetzen.

## Zielvorschläge und genehmigte Testziele

| ID  | Metrik / Parameter                       | Vorschlag                                          | Bedeutung                                                                                                |
| --- | ---------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| T1  | Stale-Schwelle / separater Observer-Poll | 900 s / 60 s                                       | Nur neue isolierte Übung; existierenden Cron nicht ändern                                                |
| T2  | First observable failure → detection     | ≤120 s                                             | Eigenständige Poll-Ausführung belegen, Scheduling-Lücken mitzählen                                       |
| T3  | Detection → external receipt             | ≤120 s                                             | Bis zum genehmigten Empfangspunkt, nicht bloß API-Annahme                                                |
| T4  | External receipt → echte Human ACK       | ≤300 s                                             | Tatsächliche menschliche Reaktion unter genehmigter Besetzung                                            |
| T5  | ACK → recovery start                     | ≤300 s                                             | Diagnosezeit eingeschlossen; keine Auto-Reparatur vor ACK im ersten Drill                                |
| T6  | Recovery start → heartbeat healthy       | ≤180 s                                             | Zwei frische Polls; kein Meterwerk-Service-RTO                                                           |
| T7  | Operational RPO Testziel                 | ≤300 s, vom Betreiber für den Drill freigegeben    | Nur Testziel; repräsentatives Profil und unabhängige Persistenz-/Restore-Evidence erforderlich; kein SLA |
| T8  | Operational RTO Testziel                 | ≤4 h, vom Betreiber für den Drill freigegeben      | Nur Testziel; Incident-Referenz bis vollständiger Geschäftsdienst; kein SLA                              |
| T9  | Operational RTO kompromittierter Host    | ≤8 h                                               | Separater späterer Scope, nicht erste On-call-Übung                                                      |
| T10 | Zeitunsicherheit / Stabilitätsfenster    | ≤1 s pro Zeitquelle; 5 min stabil, Probe alle 30 s | Bei fehlender Clock-Evidence keine belastbare Timing-Abnahme                                             |
| T11 | Evidence-Retention                       | mindestens 90 Tage ab Abschluss, Betreiberziel     | Storezugriff und konkrete Löschregel weiterhin freizugeben                                               |

Incident→Detection, Incident→ACK und Incident→Healthy werden immer vollständig
gemessen, auch wenn ihre Einzelziele erst der Owner bestimmt. Die erste
Stale-Wartezeit gehört dazu. Die Summe vorgeschlagener Teilbudgets ist kein
automatisch vereinbartes End-to-End-SLA. Der tägliche Full-Backup-Fallback von
bis zu 24 h ist eine historische Zielannahme, kein akzeptierter Ersatz für T7;
Nutzung müsste separat genehmigt und als degradierter Scope berichtet werden.
Für vertragliche SLA-Ziele steht ausdrücklich **NOT PROVIDED**.

## Prüfgates

| Gate                              | Erforderlicher Nachweis                                                                                                            | No-Go / Ergebnis bei fehlendem Nachweis                         |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| G0 Scope und Autorisierung        | Für den konkreten Run erforderliche A1–A9 bestätigt (siehe Scopebindung oben); kein gesperrter Bereich; Plan-/Kandidat-SHA fixiert | BLOCKED; nicht starten                                          |
| G1 Implementierung und Isolation  | Separater Observer/Adapter geprüft; Injection beeinträchtigt nur Test-Heartbeat; kein Loopback als externer Receipt                | BLOCKED; nicht starten                                          |
| G2 Sichere Payload                | Allowlist, Klassifikation, ID, UTC, Environment, Diagnostik ohne Secrets/Kundendaten; Offline-Negativtests bestanden               | FAILED/ABORT bei Datenrisiko; keine Nachricht senden            |
| N1 Dispatch                       | Audit vor Versuch plus echte Provider-Annahme mit Message-/Request-ID                                                              | FAILED oder INCONCLUSIVE; 2xx allein reicht nicht für N2        |
| N2 Externer Receipt               | Provider-/Kanalbeleg am genehmigten externen Empfangspunkt, UTC und korrelierte Message-ID                                         | DELIVERY_UNCONFIRMED; keine externe Abnahme                     |
| N3 Klassifikation und Korrelation | STALE_PIPELINE, durchgehend identische Incident-/Correlation-ID, richtige Umgebung                                                 | FAILED bei falscher Zuordnung                                   |
| H1 Realer Mensch                  | Identifizierter Primary/Backup bestätigt selbst; Seen separat belegt, keine automatische ACK                                       | INCONCLUSIVE/FAILED; Servicekonto zählt nicht                   |
| H2 Auditable ACK                  | UTC, Actorreferenz, authentifizierter Beleg; nachvollziehbare Append-Historie                                                      | Keine Human-Abnahme                                             |
| H3 Health-Trennung                | FAILED nach ACK belegt; Healthy erst nach Reparatur und zwei unabhängigen frischen Beobachtungen                                   | FAILED bei ACK-bedingtem Clear                                  |
| H4 Gemessene Reaktion             | Alle Pflichtzeitpunkte, Diagnose/Aktion und sieben Hauptmetriken; genehmigte Ziele erfüllt                                         | FAILED bei Überschreitung, INCONCLUSIVE bei fehlender Zeitbasis |
| P1 Operational RPO                | Repräsentative Bedingungen genehmigt; vorab genehmigtes Ziel; Commit-/Kontinuitäts-/Offsite-/Restore-Frontier unabhängig prüfbar   | PENDING/BLOCKED ohne Run; FAILED bei Zielverfehlung             |
| R1 Operational RTO                | Genehmigte Incident-Referenz; kompletter Service-/App-/Geschäftsablauf inkl. Operator und Stabilitätsfenster; Ziel erfüllt         | Keine Abnahme allein wegen DB- oder App-Ready                   |
| C1 Auditabschluss                 | Vollständige Fehl-/Attempt-Historie, Hashmanifest, unabhängige Neuberechnung, Reviewentscheidung und Findings                      | Nicht geschlossen; keine zusammenfassende PASS-Behauptung       |

Notification kann getrennt bestanden sein, während Human Response oder RPO/RTO
offen bleiben. PASS wird nur für das jeweilige tatsächlich ausgeführte und
genehmigte Gate vergeben. Ein nicht gestarteter Run ist `NOT_EXECUTED`, fehlende
Freigabe `BLOCKED`, unzureichende Evidence `INCONCLUSIVE`. Ein vollständig
belegter Zielverstoß ist `FAILED` und darf nicht als „nur unklar“ abgeschwächt
werden. Fehlhistorie und begründete Ausnahmen bleiben sichtbar.

## Verbleibende Betreiberfreigaben vor Ausführung

- PagerDuty Non-Production-Service, Routing-/Empfängerregeln und konkret
  nachweisbarer externer Receipt: **offen**.
- Primary, Backup, Lead, Reviewer, genehmigter Abbruchkontakt: **offen**.
- Sicherer Credential-Provisionierungsowner und nicht geheime Referenz: **offen**.
- Isolierte Source/Observer/Ziel, Last-/Service-Scope, UTC-Fenster: **offen**.
- T1–T11 angenommen oder konkret geändert; Vertrags-SLA separat: **offen**.
- Evidence-Store/Retention, A1–A9-Referenzen, separater Implementierungsauftrag:
  **offen**.

Nächster Schritt für eine einzelne Providerprobe ist den dedizierten PagerDuty-
Service anzulegen und den Integration Key als GitHub Secret bereitzustellen;
danach wird die bereits vorbereitete manuelle Probe gesondert ausgelöst.
Dies ist noch kein vollständiger Drill. RPO/RTO-Drills benötigen ihre eigene
Umgebungs-/Restore-Autorisierung und dürfen IAM/Staging-Blocker nicht umgehen.
