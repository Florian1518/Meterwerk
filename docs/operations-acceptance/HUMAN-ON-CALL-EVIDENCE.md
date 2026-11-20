# Human-On-Call-Evidence – Ergänzungsvertrag v1

[Ausführungskarte](HUMAN-ON-CALL-EXECUTION.md) ·
[Leere Ergänzung](human-on-call-evidence-template.json)

Die Ergänzung ändert nicht die geschlossene Schlüsselmenge des
[Basisschemas v1](EVIDENCE-SCHEMA.md). Beide Records gehören über `runId`,
`incidentKey=incidentId=correlationId` und `baseEvidenceRef` zusammen und werden
gemeinsam geprüft. Dokumentierter Vertrag, kein implementierter Runtime-Validator:
gültiges JSON oder der lokale Dokumentencheck ist keine operative Validierung.

## Implementierter lokaler Evidence-Vertrag v2

Die [leere v1-Vorlage](human-on-call-evidence-template.json) bleibt unverändert.
Der [Runner](../../scripts/oncall-drill.mjs) kopiert ihre Feldstruktur und erzeugt
separat schemaVersion=2, recordKind=HUMAN_ON_CALL_LOCAL_VALIDATION,
evidenceType=synthetic test, mode=DRY_RUN, synthetic=true, real=false.
executionStatus ist NOT_EXECUTED/RUNNING/COMPLETED/ABORTED; result ist
NOT_EXECUTED/PASS/FAIL. PASS bedeutet ausschließlich lokale Softwarevalidierung.
Der v1-Vertrag für echte Human-Runs unten wird dadurch weder gelockert noch erfüllt.

Zusätzliche Felder: provider, providerScope, environment, requestedMode, timestamps, phases,
errors, localTargetsMs und operationalStatuses. runId ist die Drill-ID;
incidentKey=correlationId ist der stabile Correlation-Key. timestamps enthält
triggerAtUtc, deliveryAtUtc, humanReceiptAtUtc, acknowledgedAtUtc,
diagnosisAtUtc/responseAtUtc (optional), resolveAtUtc und resolveReceiptAtUtc.
Alle erfassten Zeiten sind UTC mit Millisekunden; unbekannte Werte bleiben null.
metricsMs enthält berechnete lokale Intervalle; keine SLA-/RPO-/RTO-Messung.

Lokale Eventerweiterungen: receiptEvents.verificationMethod=LOCAL_HTTP_READBACK;
humanEvents.ackKind=synthetic_human_ack und
recordingMethod=operator_recorded_acknowledgement. Identity-Evidence bleibt null.
Provider-Readback beweist nur lokalen Empfang; niemals menschlichen Empfang.
resolve.searchScopeRef ist ausschließlich der Receiverprozess mit genau einem
Vorgang für den Key. Keine Behauptung über eine externe Incident-Suche.
Alle Freigaben, echte Gate-Reviews, Resolve-Human-Bestätigung und externe
Belegreferenzen bleiben leer. localTargetsMs ist ausdrücklich keine Freigabe:
Standard lokale ACK-Frist 300000 ms, Operationstimeout 3000 ms (max. 30000 ms).

validateLocalEvidence() validiert ausschließlich vollständiges lokales PASS:
Phasenfolge, beide Dispatches/Receipts, Severity, Aktion/Key, Human-Ereignisse,
UTC-Reihenfolge, ACK-Frist, Incidentbindung, unveränderte operative Statuswerte.
Manipulierte/unvollständige Evidence wird abgewiesen. Fehlerrecords bleiben FAIL
mit geschlossenen redigierten Codes, ohne Rohantworten oder Exceptions. Auch
TIMEOUT_UNKNOWN bleibt erhalten; es erfolgt kein automatischer Wiederholungsversuch.
Ein fehlgeschlagener Run wird durch Abruf von runner.evidence gesichert; die CLI
schreibt ihn im finally-Block. Audit-Ausfall stoppt weitere Dispatches; ein nicht
schreibbarer Evidence-Store kann keine dauerhafte Sicherung garantieren.

Audit schreibt DRILL_PHASE_STARTED/COMPLETED, DRILL_DISPATCH_ATTEMPT/RESULT,
DRILL_PROVIDER_RECEIPT, DRILL_HUMAN_ACK und DRILL_FAILED über appendAudit. Der Receiver schreibt separat
seine tatsächlichen lokalen Empfangsereignisse. Die CLI ergänzt networkGuard-
Zähler. Dateien bleiben unter .local/oncall-drill; sie werden nicht hochgeladen.
Diese lokalen Artefakte sind keine signierte/manipulationssichere Human-Evidence.
Für reale Evidenz gelten weiterhin sämtliche untenstehenden v1-Gates, sichere
Aufbewahrung, Identitätsprüfung, unabhängige Beobachtung und Review.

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

Resume ergänzt im lokalen Vertrag `resume.resumed`, `resume_count`, `previous_phase`, `resumed_at`, `state_version`, `recovery_reason` und `events`. Resume-Ereignisse verwenden den geschlossenen Grund `PROCESS_INTERRUPTED`. Die Metadaten bleiben `synthetic=true`, `real=false`; sie erfüllen keine Anforderungen für reale Human-Evidence. Persistenter State nutzt SHA-256-Integritätsbindungen, ist aber nicht signiert und schützt nicht gegen absichtliche Neuberechnung durch lokale Schreibberechtigte.

Resume ergänzt im lokalen Vertrag resume.resumed, resume_count, previous_phase, resumed_at, state_version, recovery_reason und events. Resume-Ereignisse verwenden den geschlossenen Grund PROCESS_INTERRUPTED. Die Metadaten bleiben synthetic=true, real=false und erfüllen keine Anforderungen für reale Human-Evidence. Persistenter State nutzt SHA-256-Integritätsbindungen, ist aber nicht signiert und schützt nicht gegen absichtliche Neuberechnung durch lokale Schreibberechtigte.

## SMTP-Transport-Evidence (Implementierung 16.11.2026)

Der [SMTP-Adapter](email-human-drill-channel.md) erweitert das vorhandene `email`-Supplement um `transportEvents`. Pro trigger/escalation/resolve werden provider, classification, drill_id, correlation_key, provider_message_id, message_id_source, send_attempt_timestamp, server_accept_timestamp, recipient, transport_result, ambiguity_state und payload_sha256 gespeichert. Hostname wird vorsorglich ausgelassen; Credentials, Benutzername, Auth-Header, Rohantworten und vollstaendige Mailtexte werden nie uebernommen.

`provider_message_id` ist die tatsaechlich gesendete RFC5322-Message-ID (`CLIENT_GENERATED_RFC5322`), nicht eine zugesicherte Provider-Queue-ID. SMTP_ACCEPTED belegt SMTP-Annahme, keine Zustellung oder menschliche Kenntnisnahme. AUTH_FAILED, SMTP_REJECTED, CONNECTION_FAILED, TIMEOUT, GATE_REVOKED und AMBIGUOUS werden ohne rohe Fehlerdetails dokumentiert. OPERATOR_REVIEW_REQUIRED blockiert Wiederholungen. Ein Intent ohne Resultat ist nach Resume ebenfalls unklar, auch wenn die Nachricht moeglicherweise noch nicht versendet wurde.

Der bestehende Run-State akzeptiert zusaetzlich LIVE_DRILL mit unveraenderlicher `live_approval`, `environment=drill`, explizitem externem Evidence-Typ und echter ACK-Kennzeichnung. Lokale Evidence darf weiterhin keine reale Abnahme behaupten; `validateLocalEvidence` lehnt LIVE_DRILL ab. Alle SMTP-Tests sind synthetische Softwaretests mit Fakes/Loopback; etwaige LIVE_DRILL-Test-State-Dateien liegen ausschliesslich temporaer und sind kein Real-Drill-Nachweis. Die Tests erzeugen keinen erfolgreichen echten Human ACK. Die Statusfelder bleiben PENDING REAL HUMAN DRILL / PENDING EXTERNAL VALIDATION.

Der aktuelle Absender `alerts@alerts.meterwerk.store` unterscheidet sich vom unveraenderten Backup. Neue Evidence leitet `backup_independent` aus dem Adressvergleich ab (aktuell `true`), ohne damit organisatorische oder Provider-Unabhaengigkeit zu behaupten. Historische Evidence bleibt unveraendert. Die neue Implementierung erzeugt keine nachtraegliche reale Evidence fuer das geplante Zeitfenster.
