# Normatives Evidence-Schema v1

Aktueller Status und einzige externe Restpunktliste: [Gesamtbewertung](ASSESSMENT.md). Nachweisklassifizierung: [Evidence Index](EVIDENCE-INDEX.md).

[Leere Vorlage](evidence-template.json) · [Paket](README.md)

Für den vollständigen Human-Drill zusätzlich den getrennten
[Ergänzungsvertrag v1](HUMAN-ON-CALL-EVIDENCE.md) und dessen leere Vorlage nutzen.
Er dokumentiert Route/Freigaben, Resolve-Receipt und Human-Bestätigung,
Incidentzuordnung, Eskalation und Nachbeobachtung. Das Basisschema und seine
geschlossene Schlüsselmenge bleiben unverändert; beide Records gemeinsam prüfen.

Dieser dokumentierte Integrationsvertrag ist noch kein eingebauter Runtime-
Validator. Die Vorlage enthält keine ausgeführten Events oder run-spezifischen Freigaben. Die zwei vorbelegten RPO-/RTO-Testziele sind keine Ausführungsevidence. Vor
Implementierung ist der Vertrag als strikte Validierung inklusive Semantik
umzusetzen. Ein leeres Template ist niemals ein bestandener Test.

## Globale Regeln

- UTF-8 JSON, `schemaVersion=1`, Environment `non-production-drill`.
  Keine Secrets, Kundendaten, Kontaktadressen oder Telefonnummern. Nur genehmigte
  nicht geheime Referenzen; Provider-Originale bleiben im genehmigten Store.
- Geschlossene Schlüsselmenge gemäß Vorlage und Verträgen unten; Erweiterungen
  benötigen neue Schema-Version/Review. Keine freien Rohlog-/Payload-Felder.
- Zeitpunkte: RFC3339 UTC mit `Z` und Millisekunden. `null` heißt nicht belegt,
  `[]` heißt keine Datensätze. Niemals fehlende Messwerte als 0 interpretieren.
  Durations sind nicht negative Integer-Millisekunden. Transaction-ID, LSN,
  exakte DB-Zeit und Bytes bleiben Strings, um Präzision zu erhalten.
- Incident-/Correlation-/Source-/Actor-Referenzen sind generierte nicht geheime
  IDs aus `A–Z a–z 0–9 . _ : -`, höchstens 120 Zeichen. Incident=Correlation.
  Git-SHAs: 40 Hexzeichen; SHA-256: 64 Hexzeichen. Referenzen müssen im Evidence-
  Katalog auflösbar sein; keine signierten URLs oder Tokens als Referenz.
- Ein Record pro Run/Incident. Wiederholung bekommt neue Run-ID; alte Events
  niemals überschreiben. Berichtigung als zusätzliche Revision mit Original-
  Referenz, Reviewer, UTC und Begründung aufbewahren.

## Top-Level-Vertrag

| Feld                                   | Typ / Pflichtinhalt                                                                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `schemaVersion`                        | Integer 1                                                                                                                             |
| `recordKind`                           | `TEMPLATE` oder `DRILL_EVIDENCE`                                                                                                      |
| `planBaseSha`                          | Akzeptierter Master-SHA                                                                                                               |
| `planRevisionSha`, `candidateSha`      | 40-Hex oder null; vor Ausführung Plan-/Implementierungsstand fixieren                                                                 |
| `runId`, `incidentId`, `correlationId` | ID oder null; bei Ausführung vollständig, Incident=Correlation                                                                        |
| `classification`, `environment`        | `STALE_PIPELINE`, `non-production-drill`                                                                                              |
| `executionStatus`                      | `NOT_EXECUTED`, `RUNNING`, `COMPLETED`, `ABORTED`                                                                                     |
| `result`                               | `PENDING`, `BLOCKED`, `PASSED`, `FAILED`, `INCONCLUSIVE`, `ABORTED`                                                                   |
| `scope`                                | Zweck sowie Provider-/Kanal-/Source-/Umgebungs-/Rollenreferenzen entsprechend Vorlage; null bis bestätigt                             |
| `approvals`                            | Array tatsächlicher Entscheidungen; keine impliziten Freigaben                                                                        |
| `approvedTargetsMs`                    | RPO 300000 ms / RTO 14400000 ms als übergebene Testziele vorbelegt; übrige Ziele null bis Freigabe; keine Messwerte oder Run-Freigabe |
| `timestamps`                           | Zehn Pflichtzeitpunkte plus Diagnose, Declaration, Beeinträchtigung, Service-/App-/Business-Readiness und Operatorvalidierung         |
| `timingEvidence`                       | Pro belegtem Zeitpunkt Herkunft, Capture-Zeit, Methode und Unsicherheit                                                               |
| `dispatchAttempts`                     | Sämtliche Versuche einschließlich Provider-Annahme und Fehlschlägen                                                                   |
| `externalReceipt`                      | Externer Empfangspunkt, korrelierte Message-ID und authentifizierter Beleg                                                            |
| `humanResponse`                        | Person-, Seen-, ACK-, Diagnose- und Aktionsbelege                                                                                     |
| `technicalHealth`                      | Fehler vor/nach ACK, Reparatur und unabhängige Healthy-Beobachtungen                                                                  |
| `metricsMs`                            | Sieben Hauptintervalle plus ergänzende Metriken, nur aus belegten Zeitpunkten                                                         |
| `rpo`, `rto`                           | Jeweilige Profile, Quellen, Einzelmessungen, Prüfergebnisse                                                                           |
| `artifacts`, `gateResults`, `review`   | Hashmanifest, gateweise Bewertung und unabhängiger Review                                                                             |

## Unterobjekte und Arrayelemente

Alle nachfolgend genannten Felder sind Pflichtschlüssel; unbekannte Werte
bleiben null, solange keine Ausführung vorliegt. Ein PASS verlangt die unten
beschriebenen Belege, nicht nur syntaktisch vorhandene Schlüssel.

`approvals[]`: `approvalId` (A1–A9), `decision` (`APPROVED`/`REJECTED`),
`actorRef`, `decidedAtUtc`, `planRevisionSha`, `evidenceRef`. Planänderungen
erfordern Bestätigung der betroffenen Freigaben.

`timingEvidence[]`: `field` (Schlüssel aus `timestamps`), `sourceRef`,
`capturedAtUtc`, `method` (`observed`/`provider-event`/`human-attested`/`derived`),
`uncertaintyMs`, `clockEvidenceRef`, `derivedFromRefs` (bei `derived` nicht leer,
sonst leeres Array). External Receipt benötigt eigenen Receiptbeleg; Seen
benötigt Provider-Read-Evidence oder zeitnahe Human-Attestation. ACK ist allein
kein exakter Seen-Zeitpunkt. Capture-Zeit und Ereigniszeit nicht verwechseln.

`dispatchAttempts[]`: `attempt` (lückenloser Integer ab 1), `dispatchedAtUtc`,
`providerAcceptedAtUtc`, `providerRequestId`, `providerMessageId`,
`deduplicationRef`, `outcome` (`ACCEPTED`/`REJECTED`/`TIMEOUT_UNKNOWN`/`FAILED`),
`httpStatus` (Integer oder null), `evidenceRef`. Providerwerte bleiben null,
wenn nicht belegt. `notificationDispatchedAtUtc` ist der erste reale Versuch;
späterer Erfolg löscht keinen früheren Timeout.

`externalReceipt`: `providerResponseReceivedAtUtc` (provider-spezifisch,
optional), `pagerDutyIncidentId` und `pagerDutyIncidentCreatedAtUtc`
(PagerDuty-spezifisch, optional), `receivedAtUtc`, `providerMessageId`,
`receiptPointRef`, `correlationId`, `verificationMethod` (`SIGNED_CALLBACK`/
`AUTHENTICATED_READBACK`/`APPROVED_CHANNEL_ATTESTATION`/null), `verified`
(boolean/null), `evidenceRef`. Felder für einen tatsächlich gewählten externen
Provider sind optional und dürfen für den Core-Test null bleiben. Eine lokale
synthetische Receiverquittung ist kein externer Empfänger-Receipt. Provider-
Annahme, Incident-Eingang und menschlicher Receipt sind getrennte Ereignisse;
HTTP 202 allein belegt keine Operatorzustellung.

`humanResponse`: `actorRef`, `identityEvidenceRef`, `seenEvidenceRef`,
`ackEvidenceRef`, `diagnosticActionCode`, `diagnosticEvidenceRef`,
`recoveryActionCode`, `recoveryEvidenceRef`. Erste Aktionscodes:
`INSPECT_TEST_HEARTBEAT` und `RESTART_TEST_HEARTBEAT`. Keine automatische
Identität als menschlichen Actor akzeptieren.

`technicalHealth`: `beforeAck`, `afterAck` (je `FAILED`/null),
`ackClearedHealth` (boolean/null), `failedEvidenceRefs` (Array),
`repairEvidenceRef`, `healthyObservations` (Array mit `observedAtUtc`,
`sourceRef`, `lastHeartbeatAtUtc`, `status=PASSED`, `evidenceRef`). Human-PASS
verlangt `afterAck=FAILED`, `ackClearedHealth=false`, Reparaturbeleg und zwei
nach Reparatur liegende unabhängige frische Beobachtungen.

`rpo.samples[]`: `probeId`, `transactionId`, `committedAtUtc`,
`commitTimestampExact`, `clientAcknowledgedAtUtc`, `commitLsn`, `timeline`,
`segment`, `baseManifestRef`, `offsiteVersionRefs` (Array),
`offsiteVerifiedAtUtc`, `verificationEvidenceRef`, `clockEvidenceRef`,
`uncertaintyMs`, `protectionLagMs`. Unverifizierte Probes bleiben enthalten,
Persistenzzeit/Beleg/Lag bleiben null. Weitere `rpo`-Felder stehen vollständig
in der Vorlage: Profil, Sampling-/Messfenster, Probe-/Zykluszahl, eingefrorene
Incident-Referenz, Frontier, fehlende bestätigte Probes, Restorebeleg und Ergebnis.
Counts müssen Rohdaten entsprechen; fehlender Frontier bedeutet unbekannt.

`rto.serviceChecks[]`: `serviceRef`, `criterionRef`, `passedAtUtc`, `result`
(`PASSED`/`FAILED`/`INCONCLUSIVE`), `evidenceRef`. Weitere `rto`-Felder:
`profileRef`, `startReference` (`incidentDeclaredAtUtc`/
`firstServiceImpairedAtUtc`/null), `scopeApprovalRef`, `stabilityWindowMs`,
`stabilityEvidenceRefs`, `businessValidationRef`, `result`. Alle genehmigten
Dienste müssen enthalten sein; ein leeres Array ist kein vollständiger Service.

`artifacts[]`: `artifactRef`, `sha256`, `sourceRef`, `capturedAtUtc`,
`sanitizationReviewRef`, `retentionUntilUtc`, `accessPolicyRef`. Rohbelege nur im
genehmigten Store; Git erhält ausschließlich bereinigte geprüfte Ableitungen.
Hashes allein beweisen keine Authentizität: Herkunft, Zugriffsschutz und Review
gehören dazu. Korrekturen erhalten neue Hashes und Originalreferenz.

`gateResults[]`: `gateId` (G0–G2/N1–N3/H1–H4/P1/R1/C1), `result`
(`PENDING`/`BLOCKED`/`PASSED`/`FAILED`/`INCONCLUSIVE`/`NOT_APPLICABLE`),
`evidenceRefs` (Array), `reviewerRef`, `reasonCode`. `NOT_APPLICABLE` nur für
vorab ausgeschlossenen Scope mit Freigabe, niemals für fehlende Evidence.

`review`: `reviewerRef`, `reviewedAtUtc`, `decision`, `evidenceRef`, `findings`
(Array mit `findingId`, `classification`, `evidenceRef`, `ownerRef`,
`disposition` aus `OPEN`/`RESOLVED`/`ACCEPTED_LIMITATION`). Freitext nur im
bereinigten referenzierten Review, nicht im Providerpayload.

## Semantische Konsistenz

Für On-call-PASS sind alle zehn Pflichtzeitpunkte belegt. Detection folgt dem
ersten beobachtbaren Fehler; Dispatch nicht vor Detection; Receipt nicht vor
Dispatch; Seen/ACK nicht vor Receipt; Recovery nach ACK/Diagnose; Healthy nach
Reparatur; Closure nach Healthy und Review. Seen darf mit ACK zeitgleich sein,
aber nur mit eigenem Beleg. Verspätete Callback-Erfassung darf nach ACK liegen;
sie verändert nicht die ursprüngliche Empfangsereigniszeit. Widersprüche oder
fehlende Clock-Evidence ergeben keine bestandene Timing-Abnahme.

Alle sieben Hauptmetriken folgen dem [Drill-Metrikvertrag](ON-CALL-DRILL.md).
Ergänzend: `observableFailureToDetection`, `receiptToSeen`, `operationalRto`,
`impairmentToBusinessRestoration`. Unsicherheit des Intervalls ist konservativ
die Summe der beiden Zeitunsicherheiten; obere Grenze mit Maximalziel vergleichen.
Negative Werte nicht auf null kappen. RTO-Startpunkt muss zum Freigabebeleg
passen und das Ende alle Readiness-/Stabilitäts-/Operator-Gates umfassen.

PASS verlangt echte Ausführung, vorher genehmigte Ziele, alle anwendbaren Gates
und unabhängigen Review. Notification-PASS darf P1/R1 nicht automatisch bestehen
lassen. Bereichsergebnisse werden getrennt geprüft; die drei offenen operativen
Abnahmen bleiben bis zu einem späteren Abnahmebericht PENDING.
