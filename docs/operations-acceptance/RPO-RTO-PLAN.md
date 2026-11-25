# Operational RPO/RTO Measurement Plan

Aktueller Status und einzige externe Restpunktliste: [Gesamtbewertung](ASSESSMENT.md). Nachweisklassifizierung: [Evidence Index](EVIDENCE-INDEX.md).

Status: **READY FOR APPROVAL**. [Freigaben und Zielvorschläge](APPROVALS-AND-GATES.md)
sind vor jeder späteren Ausführung erforderlich. Operational/SLA Acceptance
bleibt **PENDING**. Der STALE_PIPELINE-On-call-Drill allein misst keinen
DB-Verlust und keine vollständige Wiederherstellung des Geschäftsdienstes.

## Drei getrennte Aussageebenen

| Ebene                      | Aussage                                                                                | Verwendung                                                                       |
| -------------------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Technical measured RPO/RTO | Akzeptierte isolierte technische Messungen                                             | Baseline; technische Phase 3 bleibt geschlossen                                  |
| Operational target RPO/RTO | Vorab genehmigte Ziele für einen beschriebenen repräsentativen Non-Production-Betrieb  | Gegen neue, vollständige operative Evidence prüfen                               |
| Contractual/SLA RPO/RTO    | Vertragsinhalt mit vereinbartem Service, Start-/Endpunkten, Ausnahmen und Konsequenzen | Kein Vertragsnachweis und keine Zahlen verfügbar; nicht aus diesem Plan ableiten |

Unveränderte technische Baseline:

| Nachweis      | Gemessener Wert                                           | Messgrenze                                                                        |
| ------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Full Restore  | **7.471 s**                                               | Offsite-Download bis Restore-Verifier/App Readiness                               |
| PITR          | **8.068 s**                                               | Base/WAL-Download bis Target-Validierung; ohne App Readiness                      |
| Host Loss     | **28.613 s**                                              | Isolierter Docker-Drill bis Verifier/App Readiness; ohne reales Host-Provisioning |
| Technical RPO | **68.380 s** schlechtester beobachteter Post-READY-Zyklus | Commit bis verifiziertem Offsite, nach geschütztem Startup                        |

Quelle: [geschlossene technische Abnahme](../acceptance/PHASE-3-FINAL-ACCEPTANCE.md).
Diese Werte sind **keine operative SLA-Evidence**. Sie werden weder mit
menschlichen Reaktionszeiten vermischt noch als neue Ergebnisse dieses Pakets
ausgegeben. Der separate Startup-Gate-Anteil und historische Fehlversuche bleiben
in der Original-Evidence erhalten.

## Repräsentative Umgebung vorab festlegen

Operations Owner genehmigt isolierte Non-Production-Quelle und frisches
Recovery-Ziel, Code-/Image-SHAs, PostgreSQL-Version, Datenvolumen, Transaktionsrate,
Objekt-/Konfigurationsumfang, Ressourcenlimits, Netzwerkprofil, Schlüsselnutzung,
Operatorbesetzung und erwartete Abhängigkeiten. Nur eigens erzeugte Testdaten.
Die Profile müssen die gewünschte Betriebsaussage begründen; ein winziger
Fixture-Dump oder ein bereits vorbereiteter Host belegt keinen anderen Scope.

Die Genehmigung nennt ausdrücklich, ob Zielinfrastruktur vorab existiert und
welcher Provisionierungsanteil im RTO enthalten sein muss. Vorgeschlagene
Kandidaten aus technischen Branches werden vorab mit dem vorgesehenen
Deployment-Kandidaten abgeglichen. Keine Änderung akzeptierter Implementierung
in diesem Auftrag; fehlende Komponenten erfordern einen separaten Review.

Für externe Persistenz ist ein ausdrücklich genehmigtes, separates Non-Production-
Ziel mit freigegebenem Principal erforderlich. Es gibt keine stillschweigende
Nutzung des bestehenden IONOS-Admin-Kontexts oder der existierenden Testobjekte.
Hängt das gewählte Ziel von ungeklärtem ContractUserId/IAM oder einer nicht
freigegebenen Staging-Quelle ab, bleibt diese Ausführung blockiert. Kein lokaler
Ersatz wird als gleichwertiges externes Betriebsziel akzeptiert.

## Full Backup und WAL-Scope getrennt genehmigen

Das [Staging-Runbook](STAGING-RECOVERY-RUNBOOK.md) erlaubt ohne belegte
Base-/WAL-Kette nur Full Backup. Das dortige 24-h-Planungsziel ist kein Nachweis
für das 300-s-Testziel. Vorab muss die Quelle einen geeigneten Recovery Point
liefern. Ein einzelner Full Restore misst Verlusthorizont und Service-RTO;
WAL-Protection-Lag, kontinuierliche Abdeckung und Startup benötigen zusätzlich
die nachfolgende genehmigte WAL-Messung. Fehlende WAL-Evidence bleibt offen und
wird nicht aufgrund eines Full-Restore-Erfolgs auf PASSED gesetzt.

## Operational RPO: Bezugspunkte und Messverfahren

**Geschäftsreferenz:** Ein synthetisches, dauerhaft bestätigtes Business-Event
erhält eine eindeutige Probe-ID und Sequenznummer. Referenzzeit ist der
tatsächliche PostgreSQL-Commit `committedAtUtc`, nicht HTTP-Requestbeginn,
INSERT-Start, `now()` innerhalb einer offenen Transaktion oder nachträgliches
Client-Polling. Auch Zeitpunkt der Antwort an den Testclient wird getrennt
erfasst; extern bereits bestätigte Events müssen in der Verlustprüfung auftauchen.

Die vorab geprüfte Instrumentierung ordnet Transaction-ID, Commit-Zeit und
Commit-LSN/Segment einschließlich Timeline zu. Beispielsweise kann die
autorisierte isolierte DB `pg_xact_commit_timestamp` mit vorher genehmigtem
`track_commit_timestamp` verwenden. Hier wird keine DB-Einstellung geändert.
Fehlt eine verlässliche Commit-Zeit, muss ein anderes überprüfbares Verfahren
vorher genehmigt werden; ungenaue Clientzeit ersetzt sie nicht stillschweigend.
Nicht monotone oder unvollständige Reihenfolgen werden nicht nach Sequenznummer
allein als Commit-Reihenfolge interpretiert.

**Persistenzreferenz:** `offsiteVerifiedAtUtc` ist der Zeitpunkt der vollständig
nachgewiesenen externen, versionsgebundenen Persistenz des Commit-WALs einschließlich
aller Vorgänger ab einem verifizierten Base-Backup. Erforderlich: erfolgreicher
Readback, Version-/Objektreferenz, Hashprüfung, autorisierte Entschlüsselungs- und
Plaintext-Integritätsprüfung, Timeline-/Segmentkontinuität und verfügbare Recovery-
Konfiguration. Ein Upload-HTTP-Status, lokale Archivdatei oder der jüngste einzelne
WAL-Segmentname beweist diesen wiederherstellbaren Stand nicht.

**Messquellen:** DB-Commitjournal, Testclient-ACK-Journal, WAL-/Base-Manifest,
versionsgebundene externe Verifikationsbelege, unabhängige Sampler-Aufzeichnungen
und späterer Restore-Verifier. Alle verwenden UTC mit dokumentierter Clock-
Unsicherheit; UTC-Offsets werden vor/nach dem Lauf und bei Auffälligkeiten
erfasst. Die Messkette darf nicht ausschließlich auf dem ausfallenden Host liegen.

| Aspekt                     | Zur Genehmigung vorgeschlagene Ausgestaltung                                                                                                   |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Probe-/Samplingfrequenz    | Alle 5 s ein synthetischer bestätigter Probe-Commit zusätzlich zum genehmigten Lastprofil; unabhängige Persistenzabfrage alle 5 s              |
| Beobachtungsdauer          | Mindestens 60 min nach READY und mindestens 30 natürliche WAL-Zyklen; längere Bedingung gilt; getrennte Startup-Messung                        |
| Lastprofile                | Genehmigter Normalbetrieb und genehmigte repräsentative Spitzenlast; Rate, Größe und Dauer vorab als Zahlen festhalten; ohne Profile kein GO   |
| Zulässiges operatives Ziel | Genehmigtes Drill-Testziel ≤300 s; kein Vertrags-/SLA-Ziel                                                                                     |
| Datenbasis                 | Alle Commit-Probes samt Fehlern/Timeouts; keine Auswahl nur erfolgreicher Zyklen; Minimum/Median/p95/Maximum und Stichprobenzahl ausweisen     |
| Externe Verifikation       | Durch Sampler später beobachtete Bestätigung ist eine konservative Obergrenze; keine Abfragezeit als exakte physische Persistenzzeit behaupten |
| Retention                  | Betreiberziel: mindestens 90 Tage ab Abschluss für bereinigte Evidence; Store, Zugriff und Löschregel müssen noch genehmigt werden             |

Zwei Größen werden getrennt berichtet:

1. **Protection lag je Commit:** `offsiteVerifiedAtUtc − committedAtUtc`.
   Maximum aller Probes einschließlich Clock-Unsicherheit mit dem vorab
   genehmigten Ziel vergleichen. Ein 5-s-Sampling beweist keine unbeobachteten
   Transaktionen; Abdeckung und Lücken ausdrücklich ausweisen.
2. **Recovery-point loss horizon am kontrollierten Incident:** Letzter aus der
   externen, lückenlosen Kette wiederherstellbarer Commit zum eingefrorenen
   Incident-Zeitpunkt (`recoverableThroughCommitAtUtc`). Die Zeitspanne
   `incidentReferenceAtUtc − recoverableThroughCommitAtUtc` ist die konservative
   zeitliche Exposition. Gleichzeitig tatsächliche verlorene bestätigte Probe-
   IDs, Anzahl und älteste/neuste fehlende Commitzeit berichten. Bei inaktiver
   Quelle bedeutet ein alter letzter Commit nicht automatisch verlorene Daten;
   Leerlauf und „0 verlorene Events“ getrennt ausweisen. Bei fehlendem Frontier
   ist der Wert unbekannt, nicht null.

Ein zeitpunktgebundener Evidence-Snapshot friert Base-/WAL-Versionen ein.
Nachträgliche Uploads dürfen den Recovery-Point am Incident nicht rückwirkend
verbessern. Ein eigener autorisierter Restore in ein frisches Testziel prüft,
dass der deklarierte Frontier und sämtliche zuvor als persistent markierten
Probes tatsächlich wiederherstellbar sind. Dieser Schritt wird hier nur geplant.
Ohne solchen Nachweis ist Protection-Lag messbar, vollständige operative
Recovery-Point-Abnahme aber nicht bestanden.

**Fehlerklassifikation:** `RPO_TARGET_EXCEEDED`, `WAL_GAP`,
`OFFSITE_UNVERIFIED`, `INTEGRITY_FAILURE`, `COMMIT_REFERENCE_MISSING`,
`CLOCK_OR_ORDER_INVALID`, `SAMPLING_GAP`, `RESTORE_FRONTIER_MISMATCH`.
Fehlende Messung = INCONCLUSIVE, fehlende Freigabe = BLOCKED, gemessene
Zielüberschreitung = FAILED. Keiner dieser neuen operativen Befunde verändert
rückwirkend die abgeschlossene technische Baseline.

## Operational RTO: Uhr läuft bis zum Geschäftsdienst

Primäre RTO-Referenz ist `incidentDeclaredAtUtc`: authentifizierte Erklärung
des Incident Leads nach dem genehmigten Szenario. Zusätzlich sind erste
Servicebeeinträchtigung, Injektion und Detection erforderlich, damit verspätete
Deklaration nicht verborgen bleibt. Falls der Betreiber stattdessen die erste
Servicebeeinträchtigung als Zielreferenz verlangt, wird dies **vorher** genehmigt.
Keine nachträgliche Wahl des günstigeren Startpunkts.

| Meilenstein                  | Erforderlicher Beleg                                                                                                                                    |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Incident declaration         | Lead, Incident-ID, UTC, freigegebener Scope, betroffene Testdienste                                                                                     |
| Recovery start               | Tatsächlicher Beginn der ersten Wiederherstellungsaktion; Person, UTC, Aktionsbeleg                                                                     |
| Service readiness            | DB erreichbar/konsistent; genehmigte Broker-, Storage-, Queue-, Worker-, Konfigurations- und Netzwerkpfade funktional; Einzelbelege                     |
| Application readiness        | Health/Ready plus Schema-/Migrations-/Tenant-/FK-Verifier auf Testdaten; normale Anfragen tatsächlich zulässig; Startup-/WAL-Schutz erfüllt             |
| Operator validation          | Reale Person prüft vereinbarten synthetischen Geschäftsablauf und Ergebnisse, Datum/UTC/Beleg                                                           |
| Business-service restoration | Sämtliche genehmigten Serviceprüfungen einschließlich Operatorvalidierung bestanden und Stabilitätsfenster beendet; diesen Zeitpunkt als Ende verwenden |

Vorschlag für vollständige Serviceprüfung: Testnutzer meldet sich an, erzeugt
einen genehmigten synthetischen Geschäftsvorgang, liest das korrekte Ergebnis
zurück; erforderliche Worker verarbeiten ihn, benötigte Queue läuft kontrolliert
ab, benötigter Objektzugriff und Bericht funktionieren. MQTT nur mit genehmigtem
Simulator, niemals realer Hardware. Kein neuer fachlicher Zugriffspfad in diesem
Plan. Der Owner muss vorab die genaue Service-/Dependency-Checkliste festlegen;
nicht benötigte Komponenten ausdrücklich ausschließen und Ergebnis entsprechend
benennen. Ein einzelnes `/api/health/ready` genügt nicht für „complete service“.

Nach den ersten erfolgreichen Prüfungen Vorschlag **5 min** Stabilität mit
Prüfungen alle **30 s**, einschließlich erneuter Abschlussprüfung; jeder relevante
Fehler setzt das Stabilitätsfenster zurück. Keine Pause oder Rückdatierung der
RTO-Uhr. Provisionierung, verfügbare Schlüssel, Restore, Konfiguration, Startup-
Wartezeit, Verifikation und Operatorzeit liegen innerhalb der genehmigten
Messgrenze. Vorab bereitgestellte Infrastruktur explizit im Scope festhalten.

Metriken: declaration→recovery start, recovery start→service ready,
service ready→app ready (nur wenn Reihenfolge fachlich zutrifft; ansonsten
beide Einzelzeitpunkte), app ready→operator validation, declaration→business
restored. Zusätzlich first impairment→business restored berichten.
**Primäre operative RTO = businessServiceRestoredAtUtc − genehmigter Startpunkt.**
Incident closure kann später liegen und wird separat erfasst.

Genehmigtes Drill-Testziel für den ersten isolierten Recovery-Fall **≤4 h**.
**≤8 h** bleibt ausschließlich ein Vorschlag zur späteren Freigabe für einen
separaten kompromittierten-Host-Fall; dieser Fall ist nicht Bestandteil des
ersten STALE_PIPELINE-Drills. Keine
Vertragszahl wird behauptet. Normalfall und Host-Loss müssten jeweils eigene
genehmigte Run-IDs, Startbedingungen, Recovery-Quellen und Ergebnisse erhalten.

`RTO_TARGET_EXCEEDED`, `SERVICE_NOT_READY`, `APP_NOT_READY`,
`BUSINESS_VALIDATION_FAILED`, `CLOCK_OR_ORDER_INVALID` und `SCOPE_INCOMPLETE`
sind getrennte Fehler. Überfälliger oder abgebrochener Lauf bleibt FAILED bzw.
ABORTED; seine Laufzeit wird nicht als erfolgreiches RTO-Ergebnis gespeichert.

## Unabhängige Bewertung

Reviewer erhält bereinigte Rohzeitpunkte, Quellen, vollständige Attempt-Historie,
Clock-Unsicherheiten, Hashmanifest, Kandidaten-SHAs, genehmigte Ziele und
Umgebungs-/Lastbeschreibung. Er berechnet Metriken neu, prüft Restore-Frontier
und Geschäftsablauf und zeichnet jedes Gate separat ab. Ein einzelner
repräsentativer Non-Production-Lauf belegt nur seinen genehmigten Scope, keine
Dauerverfügbarkeit oder Production-/Vertrags-SLA. Fehlende Wiederholungs- und
Langzeitabdeckung ist im Ergebnis sichtbar zu lassen.

Reale Staging-Recovery-Vorbereitung: [Execution Package](RECOVERY-EXECUTION-PACKAGE.md), v2-Preflight und leerer Run-State. Preparation READY; Execution BLOCKED; keine reale RPO-/RTO-Messung.
