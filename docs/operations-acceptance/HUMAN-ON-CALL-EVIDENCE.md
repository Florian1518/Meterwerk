# Human-On-Call-Evidence – Ergänzungsvertrag v1

[Ausführungskarte](HUMAN-ON-CALL-EXECUTION.md) ·
[Leere Ergänzung](human-on-call-evidence-template.json)

Die Ergänzung ändert nicht die geschlossene Schlüsselmenge des
[Basisschemas v1](EVIDENCE-SCHEMA.md). Beide Records gehören über `runId`,
`incidentKey=incidentId=correlationId` und `baseEvidenceRef` zusammen und werden
gemeinsam geprüft. Dokumentierter Vertrag, kein implementierter Runtime-Validator:
gültiges JSON oder der lokale Dokumentencheck ist keine operative Validierung.

## Vorlage und tatsächlicher Run

Vorlage bleibt `HUMAN_ON_CALL_SUPPLEMENT_TEMPLATE`, `operator preparation`,
`NOT_EXECUTED`, `BLOCKED`. IDs, Zeiten, Personen, Freigaben und Messungen=null;
Eventarrays leer. Erst in einer privaten Kopie für einen real genehmigten Run:
`recordKind=HUMAN_ON_CALL_SUPPLEMENT`, `evidenceType=human operational validation`.
Die Kategorie bezeichnet den Nachweistyp, nicht Erfolg. `executionStatus`:
NOT_EXECUTED/RUNNING/COMPLETED/ABORTED; `result`:
BLOCKED/PENDING/PASSED/FAILED/INCONCLUSIVE/ABORTED. Lokale Tests dürfen keine
realen Runrecords dieses Typs erzeugen.

Alle Vorlagenschlüssel sind Pflicht. `binding` enthält nicht geheime auflösbare
Referenzen auf konkrete Personen, Route, Bedienfolgen, Mapping, Rendering,
Zugriff, Retention und Abbruch. Keine Secrets, Kontaktdaten oder Rohpayloads.
Zeitfenster/Retention/Ereignisse: RFC3339 UTC mit Millisekunden und `Z`.
Unbekannt=null, nicht 0. IDs, SHAs, Artifact-/Identity-/Zeitbelege folgen dem
Basisschema. Erweiterungen der folgenden geschlossenen Arrayverträge erfordern
neue Ergänzungsversion und Review.

## Eventverträge

| Array              | Pflichtfelder je Element / Semantik                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dispatchEvents`   | `action` (TRIGGER/RESOLVE/ESCALATION/ABORT_NOTICE), `attempt` (ab 1 je Aktion lückenlos), `correlationId`, `dispatchedAtUtc`, `payloadSha256`, `routeRef`, `recipientSetRef`, `severity`, `priority`, `testLabelVerified` (boolean), `egressEvidenceRef`, `providerAcceptedAtUtc`, `providerMessageRef`, `providerIncidentRef`, `outcome` (ACCEPTED/REJECTED/TIMEOUT_UNKNOWN/FAILED), `evidenceRef`. Annahme ist kein Receipt |
| `receiptEvents`    | `action` (wie Dispatch), `correlationId`, `providerMessageRef`, `providerIncidentRef`, `receiptPointRef`, `receivedAtUtc`, `capturedAtUtc`, `verificationMethod` (SIGNED_CALLBACK/AUTHENTICATED_READBACK/APPROVED_CHANNEL_ATTESTATION), `verified` (boolean), `evidenceRef`; muss tatsächlichem Dispatch zugeordnet sein                                                                                                      |
| `humanEvents`      | `event` (SEEN/ACK/DIAGNOSIS/REPAIR_START/RESOLVE_CONFIRMED), `actorRef`, `identityEvidenceRef`, `correlationId`, `occurredAtUtc`, `capturedAtUtc`, `channelRef`, `evidenceRef`; DIAGNOSIS belegt INSPECT_TEST_HEARTBEAT, REPAIR_START belegt RESTART_TEST_HEARTBEAT                                                                                                                                                           |
| `escalationEvents` | `reasonCode`, `deadlineAtUtc`, `escalatedAtUtc`, `actorRef`, `recipientRef`, `routeRef`, `correlationId`, `approvalRef`, `dispatchEvidenceRef`, `responseEvidenceRef`, `outcome` (NO_RESPONSE/ACKNOWLEDGED/ABORTED); Entscheidung und Versand separat belegen                                                                                                                                                                 |
| `timingEvidence`   | `field` (eindeutiger JSON-Pfad im Basis-/Ergänzungsrecord), `sourceRef`, `capturedAtUtc`, `method` (observed/provider-event/human-attested/derived), `uncertaintyMs`, `clockEvidenceRef`, `derivedFromRefs`; für alle gemessenen Endpunkte                                                                                                                                                                                    |
| `gateResults`      | `gateId` (HC-GO/HC-TRIGGER/HC-RECEIPT/HC-IDENTITY/HC-ACK/HC-RESPONSE/HC-HEALTH/HC-RESOLVE/HC-SINGLE-INCIDENT/HC-TIMING/HC-CLEANUP/HC-REVIEW), `result` (PENDING/BLOCKED/PASSED/FAILED/INCONCLUSIVE), `evidenceRefs`, `reviewerRef`, `reasonCode`; alle zwölf Gates Pflicht, Kontrollnamen sind keine Evidence-IDs                                                                                                             |
| `findings`         | `classification`, `occurredAtUtc`, `evidenceRefs`, `ownerRef`, `disposition` (OPEN/RESOLVED/ACCEPTED_LIMITATION), `reviewEvidenceRef`; Fehler/Spätmeldungen auch nach Cleanup erhalten                                                                                                                                                                                                                                        |

Basisrecord enthält Trigger-Dispatches/-Receipt und allgemeine Timeline.
Ergänzung enthält die gesamte Aktionstimeline einschließlich Resolve/Eskalation.
Doppelte Werte müssen übereinstimmen. Fehlt eine Provider-Incident-ID, bleibt
sie null; genehmigtes prüfbares Threadmodell steht in `searchScopeRef`.
Keine erfundene ID als Ersatz. Anwendbare, aber unbekannte Eventwerte bleiben
null; ein PASS verlangt trotzdem die jeweiligen Pflichtbelege.

## Resolve und Timing

Erwartet: Incidentanzahl vor Trigger 0, nach Trigger/Resolve 1 korrelierter
Vorgang, zusätzliche Incidents 0, `sameIncidentVerified=true`. Zählungen stammen
aus vollständigem genehmigtem Suchscope, nicht nur lokaler Keygleichheit.
Message-/Attemptbelege einschließlich Reminder und Duplikaten erhalten.
`observationEndedAtUtc` liegt nach dem genehmigten Nachbeobachtungsfenster,
beginnend mit dem späteren Zeitpunkt aus Resolve-Receipt und Human-Bestätigung.
Ohne belegte Suche kein HC-SINGLE-INCIDENT-PASS.

`approvedTargetsMs`: positive ganze Millisekunden erst nach referenzierter
Freigabe; Clock-Unsicherheit 0 nur mit Beleg. Backup-Frist beginnt beim tatsächlichen
Eskalationsdispatch, Gesamtdauer bei Injektion. Übrige Bezugspunkte stehen in
der Ausführungskarte. Alle Fristen vorher genehmigen, keine Vorschläge übernehmen.
Metriken aus tatsächlichen Zeitpunkten samt Unsicherheit, bei fehlenden Endpunkten
null. RPO/RTO werden durch diesen Drill weder gemessen noch auf PASSED gesetzt.

## Review

Alle zwölf Gates benötigen Review: Freigabe/Binding, TEST/Routing/Severity,
externer Trigger-Receipt, Identität/ACK/Diagnose, FAILED nach ACK, Reparatur und
zwei frische Healthy-Beobachtungen, externer Resolve mit Human-Bestätigung,
kein zweiter Incident, Timing, Cleanup/Retention. `goDecision.decision`:
GO/NO_GO oder null. `review.decision`: PASSED/FAILED/INCONCLUSIVE/ABORTED oder null.
PASS nur mit allen Belegen und ohne verletztes Pflichtgate. Akzeptierte Einschränkung
hebt einen Frist-/Zustell-/Korrelationsfehler nicht auf. Vorbedingungen fehlen:
BLOCKED; Ausführung verletzt Gate: FAILED; unzureichende Evidence: INCONCLUSIVE;
Abbruch: ABORTED plus gateweise erhaltene Fehler. Wiederholung ist neuer Record.
