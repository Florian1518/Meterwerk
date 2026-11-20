# Human External Notification / On-Call – Ausführungskarte

Basis: `81d99486d6510adb64f8c04ec98a0a39da885166`.
**NOT_EXECUTED / BLOCKED bis konkrete Kanalanbindung und Freigabe vorliegen.**
**Human external notification / on-call response: PENDING REAL HUMAN DRILL.**
Core Alerting bleibt PASSED nur im lokalen/synthetischen Scope. Kein Versandauftrag.

[Drillübersicht](ON-CALL-DRILL.md) · [Gates](APPROVALS-AND-GATES.md) ·
[Gesamtstatus und einzige Restpunktliste](ASSESSMENT.md) ·
[Ergänzungsvorlage](human-on-call-evidence-template.json) ·
[Ergänzungsvertrag](HUMAN-ON-CALL-EVIDENCE.md)

## Lokaler Drill-Runner (Software capability, 13.11.2026 UTC)

[Runner](../../scripts/oncall-drill.mjs), [CLI](../../scripts/oncall-drill-cli.mjs),
[lokaler Provider](../../scripts/oncall-local-provider.mjs) und der erweiterte
[bestehende Receiver](../../scripts/synthetic-webhook-receiver.mjs) nutzen
createNotification, dispatchNotification und appendAudit aus dem Watchdog.
Der Watchdog-CLI und seine GitHub-Abfrage werden nicht gestartet.

```sh
pnpm drill:oncall
pnpm drill:oncall:validate
```

Der erste Befehl meldet **DRILL MODE: DRY_RUN**, NOT_EXECUTED und startet keinen
Receiver. Der zweite führt die Runner-Tests und anschließend ausschließlich
Trigger → lokales Readback → synthetic_human_ack → Resolve → lokales Readback
mit einem neuen Key aus. Er bleibt DRY_RUN; nur die ausdrücklich angeforderte
lokale Simulation versendet HTTP an einen eigens gestarteten 127.0.0.1-Receiver.
Ohne Paketmanager sind dieselben lokalen Befehle verfügbar:

```sh
node --import ./scripts/oncall-network-guard.mjs --test tests/oncall-drill.test.mjs
node scripts/oncall-drill-cli.mjs --validate-local
```

Keine Paketinstallation nötig. CLI akzeptiert ausschließlich --validate-local;
Live-, Endpoint-, Empfänger- und Konfigurationsargumente werden abgewiesen.
Environment-Variablen aktivieren keinen Live-Modus und liefern keine Credentials.
Artefakte: .local/oncall-drill/local-&lt;UUID&gt;/ mit audit.jsonl, receiver.jsonl und
evidence.json. Der Lauf verwendet einen neuen Run/Key und überschreibt keinen
Auditpfad. Lokaler Fehler: Exit 1, FAIL-Evidence; keine automatischen Retries.

Zustände: PRECHECK → TRIGGER → DELIVERY_RECEIPT → HUMAN_ACK → RESOLVE →
RESOLVE_RECEIPT → EVIDENCE_FINALIZATION → COMPLETED. Jeder Schritt schreibt
vorher/nachher Audit; Fehler führen terminal zu FAILED/ABORTED mit Fehlercode.
Ein TIMEOUT_UNKNOWN bedeutet unklare Zustellung, nicht sichere Nichtzustellung.
Es gibt keinen automatischen Wiederanlauf und keinen Resolve nach einem Fehler.
Bei lokalem Fehler wird der isolierte Receiver beendet; externe Cleanup-Kommunikation
wird nicht implementiert oder ausgelöst.

### Provider-Vertrag und kontrollierter Operator-Schritt

| Funktion                         | Lokaler Provider | Bedeutung                                                               |
| -------------------------------- | ---------------- | ----------------------------------------------------------------------- |
| trigger(payload, {signal})       | ja               | Bestehender Envelope; critical/high; Annahme noch kein Human-Receipt    |
| getReceipt(key, {signal})        | ja               | Separates Readback vom lokalen Receiver, Key/Aktion/Incident/UTC prüfen |
| acknowledge()                    | nein             | capabilities.acknowledge=false; keine Provider-ACK vortäuschen          |
| resolve(payload, {signal})       | ja               | info/normal, gleicher Key; unbekannte/geschlossene Keys abweisen        |
| getResolveReceipt(key, {signal}) | ja               | Readback desselben Incidents; kein zweiter Vorgang                      |

Provider-Receipt enthält accepted, correlationId, incidentKey, eventAction,
receivedAt, providerIncidentRef, incidentCount und evidenceType. Die vier
Pflichtfunktionen müssen in capabilities und als Methoden vorhanden sein.
Der Runner ist vom Transport getrennt und erlaubt ausschließlich Scope loopback;
die CLI bindet ausschließlich den eingebauten local-http-Provider. Die interne
providerIncidentRef darf vom Correlation-Key abweichen, muss aber bei Trigger und
Resolve identisch sein. Andere Providerverträge werden nur offline mit Fixtures
geprüft. PagerDuty bleibt separat optional und trigger-only, ohne vollständige
Resolve-/Readback-/Human-ACK-Fähigkeit und ohne Aufruf durch diesen Runner.

Die schrittweise API hält nach deliveryReceipt() bei HUMAN_ACK an. Ein Operator
bestätigt über humanAck(input) den Receipt (receiptConfirmed), denselben
correlationKey, actorRef, evidenceRef, receiptAtUtc und acknowledgedAtUtc.
Optional: diagnosisAtUtc und responseAtUtc. UTC, Reihenfolge und ACK-Frist werden
geprüft; verspätete Beobachtungen bleiben als FAIL erhalten. Providerannahme,
menschlicher Empfang und ACK sind getrennt. Die lokale Implementierung akzeptiert
nur kind=synthetic_human_ack und markiert recordingMethod=operator_recorded_acknowledgement.
Das authentifiziert keine Person. Für einen echten Drill muss ein genehmigter
Operator-/Identitätskanal diesen Schritt anbinden; lokale Eingaben dürfen nicht
als reale ACK umetikettiert werden. Die CLI simuliert diesen Schritt automatisch.

### Grenzen und spätere Live-Anbindung

LIVE erfordert gleichzeitig liveDrill=true und eine approval-Bindung mit
passendem provider, channelRef, recipientRef und sendApprovalRef. Fehlt eine
Voraussetzung: LIVE_APPROVAL_REQUIRED vor Provideraufruf. Auch vollständige
Deklarationen führen derzeit zu LIVE_PROVIDER_NOT_IMPLEMENTED. Diese Version
liefert keinen ausführbaren externen Versandpfad. Freigabereferenzen
allein sind keine verifizierten Freigaben. Vor einem späteren Live-Release müssen
konkreter Adapter, authentifizierte Approval-/Empfängerbindung, Zeitfenster,
Identitäts-/Receipt-Nachweise und Abbruch-/Cleanup-Pfad geprüft und implementiert
werden. PagerDuty ist dabei keine Voraussetzung; IONOS ist keine Abhängigkeit.

Die lokale Kette belegt Softwarefähigkeit, keine Heartbeat-Injektion, unabhängige
Healthy-Beobachtung, tatsächliche Diagnose/Reparatur, externe Zustellung oder
Human-Response. Der dokumentierte reale Ablauf unten bleibt vollständig nötig.
Der Receiver hält Incidentzustand pro Prozess; keine persistente Deduplizierung
über Neustarts. Keine Wiederaufnahme eines unterbrochenen Runs; neuer Run/Key.

**HUMAN ON-CALL DRILL RUNNER: LOCALLY VALIDATED**

**HUMAN EXTERNAL NOTIFICATION / ON-CALL: PENDING REAL HUMAN DRILL**

**PHASE 3 OPERATIONAL ACCEPTANCE: PENDING EXTERNAL VALIDATION**

## Zweck, Scope und technische Grenze

Zu prüfen: isolierter Fehler → Meterwerk-Klassifikation → externer Kanal →
benannte Person → authentifizierte ACK → Diagnose/Reparatur → unabhängige
Healthy-Beobachtungen → korreliertes externes Resolve. Alarmklasse
**STALE_PIPELINE**, Trigger **critical/high**, Resolve **info/normal**.
Dies sind interne Testwerte; das Kanalmapping benötigt Freigabe. Keine SLA.

Beteiligt: dedizierter Test-Heartbeat, unabhängiger Observer,
`classifyObservation`, `createNotification`, genehmigter Adapter/Kanal,
On-Call/Backup, Lead und Reviewer. Runtime-Environment bleibt `synthetic`,
Evidence-Scope `non-production-drill`. RPO/RTO, echte WAL-Pipeline, Staging/
Production, IAM, IONOS, Kundendaten, Hardware und produktive Incidents sind ausgeschlossen.

Die vorhandene `wal-watchdog.mjs`-CLI fragt GitHub ab und sendet bei FAILED
Trigger, aber keinen automatischen Resolve. Sie wird nicht einfach gestartet
oder umkonfiguriert; der GitHub-Schedule bleibt unverändert. Die reinen
Klassifikations-/Payload-Funktionen können separat importiert werden.
Der optionale PagerDuty-Adapter unterstützt bisher nur Trigger. Ohne gesondert
genehmigten und geprüften Resolve-/Readback-Pfad ist er für diesen gesamten
Drill nicht ausführungsbereit. Ein lokaler Receiver ist kein externer Kanal.
`recordAcknowledgement` schreibt lediglich ein Auditrecord und authentifiziert
keine Person; Identitätsbelege müssen vom genehmigten ACK-Kanal stammen.

## GO/NO-GO vor dem Run

Lead und unabhängiger Observer prüfen A1–A5 und A8–A9 gemeinsam. Alle Angaben
werden im geschützten Run-Paket konkret ausgefüllt. Fehlender Eintrag: NO-GO,
BLOCKED, kein Versand. Keine echten Adressen oder Secrets im Repository.

| Voraussetzung      | Vor GO konkret festzuhalten                                                                                                                                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Kanal/Route        | Genehmigter Provider/Service, dedizierter Testkanal, externe Empfangsgrenze, Empfänger-Allowlist, Trigger/Resolve und Severity-/Priority-Mapping                                                                   |
| Personen           | Benannter On-Call und Ersatzempfänger, Identitätsreferenzen, genehmigter Eskalationsweg und Abbruchkontakt                                                                                                         |
| Versandfreigabe    | Entscheidende Person, UTC, Beleg, Plan-/Code-SHA, erlaubte Empfänger; Trigger, Resolve und erlaubte Eskalations-/Abbruchkommunikation ausdrücklich umfasst                                                         |
| Zeitfenster        | Start/Ende UTC, maximale Dauer, Antwortfristen, Resolve- und Nachbeobachtungsfenster; kein Versand außerhalb ohne erneute Freigabe                                                                                 |
| Unabhängigkeit     | Lead injiziert; On-Call repariert; Observer unabhängig von Fehlerquelle und Operator; Reviewer weder Injector noch Responder                                                                                       |
| Aufbewahrung       | Genehmigter Store, Rollen/Zugriff, Retention/Löschregel und Reviewer; mindestens 90 Tage als zu bestätigendes Ziel                                                                                                 |
| Messung            | UTC-Zeitquelle/Unsicherheit vor und nach Run; Poll, Threshold und alle unten genannten Fristen als Drillziele genehmigt                                                                                            |
| Ausführungsbindung | Versionsgebundene tatsächliche Tools/UI-Schritte oder Befehlsreferenzen für Heartbeat Start/Stop, Observer, Trigger, Readback, ACK, Reparatur, Resolve und Incident-Suche; Parameter, Timeout und Abbruchkriterien |
| Kanalreview        | Gerenderte Trigger-/Resolve-Vorschau, Routing und Identitäts-/Receipt-Verfahren geprüft; sichere Credential-Bereitstellung über genehmigten Store                                                                  |

Hier wird keine Provider-CLI erfunden. Ohne geprüfte konkrete Ausführungsbindung
ist das Verfahren vorbereitet, aber kein ausführungsbereiter Kanal nachgewiesen.
Die Bindung darf keine beliebigen Endpunkte oder Production-Ressourcen verwenden.
Diese Angaben konkretisieren Restpunkte 14–16 der Gesamtbewertung; DB-Recovery
und IONOS sind keine Abhängigkeit dieses separaten Heartbeat-Drills.

## Vorbereitete Testnachrichten – nicht senden

Render-Vorlagen, keine versandten Ereignisse. `<...>` erst beim genehmigten Run
ersetzen. Ein neuer Schlüssel `drill:<run-id>` (maximal 120 Zeichen, nur
A–Z/a–z/0–9/`._:-`) bleibt durch Trigger, ACK, Eskalation und Resolve gleich.
TEST-Kennzeichnung muss in Betreff/Preview und Nachrichtentext sichtbar bleiben.

```text
TEST / DRILL – Meterwerk – STALE_PIPELINE – KEINE PRODUCTION-STÖRUNG
Action: TRIGGER
Environment: synthetic (non-production-drill)
Severity: critical | Priority: high (Drill-Testwerte)
Incident-Key: <drill:run-id>
Correlation-Key: <derselbe Incident-Key>
UTC Timestamp: <YYYY-MM-DDTHH:mm:ss.sssZ>
Erwartete Aktion: Als TEST erkennen, über den genehmigten Kanal mit diesem
Key bestätigen; nur den benannten Test-Heartbeat prüfen und nach Diagnose
über die freigegebene Bedienfolge neu starten. Keine Production-Aktion.
Dies ist eine genehmigte Übung. Es liegt keine reale Production-Störung vor.
Bei unbekanntem Key/falschem Empfänger: keine Reparatur; Drill Lead informieren.
```

```text
TEST / DRILL – Meterwerk – RESOLVE – KEINE PRODUCTION-STÖRUNG
Action: RESOLVE
Environment: synthetic (non-production-drill)
Classification: STALE_PIPELINE (ursprüngliche Alarmklasse)
Severity: info | Priority: normal (Drill-Testwerte)
Incident-Key: <derselbe drill:run-id>
Correlation-Key: <derselbe Incident-Key>
UTC Timestamp: <tatsächlicher Resolve-Ereigniszeitpunkt>
Erwartete Aktion: Resolve zu genau diesem Test-Incident bestätigen.
Der Test-Heartbeat ist nach Reparatur unabhängig als healthy beobachtet.
Keine reale Production-Störung. Keine weitere Infrastrukturaktion ausführen.
```

Das genehmigte Rendering setzt die Pflichtfelder aus dem Core-Envelope ein.
`context` bleibt unter 240 Zeichen. Trigger-Kontext:
`TEST/DRILL ONLY. No real Production incident. ACK this key via approved channel; inspect and restart only the approved test heartbeat.`
Resolve-Kontext:
`TEST/DRILL ONLY. No real Production incident. Test heartbeat healthy; confirm RESOLVE for this same key. No infrastructure action.`
Kennzeichnung, Key und Environment dürfen nicht abgeschnitten oder überschrieben
werden. Mapping-/Renderingfehler: vor Versand NO-GO, nach Versand FAILED.

## Ablauf für einen später genehmigten Run

| Schritt / Owner       | Aktion                                                                                                                                                                                                                                   | Evidence / Stop-Regel                                                                                                                                                                  |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Lead + Observer     | GO, SHA, Zeitfenster, Route und Empfänger abgleichen; Run/Key fixieren; Trigger-/Resolve-Vorschau prüfen                                                                                                                                 | Freigabe-/Binding-Refs, UTC, Payloadhash; fehlt etwas: kein Versand                                                                                                                    |
| 2 Observer            | Test-Heartbeat über genehmigte Bindung starten/beobachten; zwei frische PASSED-Beobachtungen; externe Suche nach neuem Key ergibt 0                                                                                                      | Ressourcen-/Clock-/Baseline-Belege; Observerausfall: Abbruch                                                                                                                           |
| 3 Lead                | Ausschließlich dedizierten Heartbeat über freigegebenen Stop-Schritt anhalten; keine live WAL-Datei oder fremden Prozesse ändern                                                                                                         | `incidentInjectedAtUtc` beim tatsächlichen Stopp und Aktionsbeleg; nicht rückdatieren                                                                                                  |
| 4 Observer            | Unabhängig pollen: `infrastructureOk=true`, `status=PASSED`, `checkedAt` tatsächlicher letzter Heartbeat. `classifyObservation(observation, now, approvedStaleThresholdMs)` ergibt bei `now-checkedAt > threshold` FAILED/STALE_PIPELINE | Letzter Heartbeat, erster beobachtbarer Grenzübertritt und tatsächliches `detectedAtUtc`, Methode/Unsicherheit. Andere Klasse: stoppen                                                 |
| 5 Lead                | Ein Trigger mit `createNotification`: Detection-UTC, `synthetic`, `STALE_PIPELINE`, TEST-context, fester Key, `eventAction=trigger`; einmal über geprüfte Bindung versenden                                                              | Dispatch-UTC, Attempt 1, Payloadhash, Route, Transportstatus. Core hat keine automatischen Retries                                                                                     |
| 6 Observer            | Ausgehenden Versuch mit authentifiziertem externen Readback/Callback des genehmigten Empfangspunkts korrelieren                                                                                                                          | Egress-/Gatewaybeleg, Providerannahme und externe Message-/Incident-Ref getrennt. HTTP 2xx allein beweist keinen Receipt; erst externer Beleg bestätigt die Grenze außerhalb Meterwerk |
| 7 On-Call             | TEST, Empfänger und Key prüfen; Seen und ACK über genehmigten authentifizierten Kanal bestätigen                                                                                                                                         | Actor-/Identity-Ref, Seen-/ACK-UTC und separate Belege; keine stellvertretend erfundene ACK                                                                                            |
| 8 Observer + On-Call  | Observer belegt FAILED unmittelbar nach ACK. On-Call diagnostiziert `INSPECT_TEST_HEARTBEAT`; startet nur diesen Heartbeat über genehmigte Bindung (`RESTART_TEST_HEARTBEAT`)                                                            | Diagnose-UTC/-Beleg als definierte Response; Reparaturstart/-Beleg. ACK verändert Health nicht                                                                                         |
| 9 Observer            | Zwei aufeinanderfolgende frische PASSED-Beobachtungen in unterschiedlichen genehmigten Polls nach Reparatur                                                                                                                              | Echte frische Heartbeats und Zeitbelege; zweite Beobachtung = `healthyAgainAtUtc`; kein Healthflag setzen                                                                              |
| 10 Lead               | Erst jetzt Resolve erzeugen: gleicher Key, neue UTC, ursprüngliche Klasse, TEST-context, `eventAction=resolve`; einmal über geprüfte Resolve-Bindung senden                                                                              | info/normal, Resolve-Dispatch, Hash, Providerannahme und Attempts getrennt vom Trigger                                                                                                 |
| 11 Observer + On-Call | Externen Resolve-Receipt prüfen; Person bestätigt RESOLVE für denselben Key; Readback zeigt denselben resolved/closed Incident/Thread                                                                                                    | Beide Nachrichtenreferenzen, Human-Bestätigung, vollständige Incident-Suche im genehmigten Kanal/Zeitraum; kein zweiter Incident                                                       |
| 12 Lead + Reviewer    | Genehmigte Nachbeobachtung auf Spätmeldungen/Duplikate; Testressourcen kontrolliert beenden, externe Disposition/Evidence sichern; Review                                                                                                | Closure erst nach Resolve, Nachbeobachtung und Review; Cleanup-/Retentionbeleg. Fehler bleiben erhalten                                                                                |

Ohne Provider-Incidentobjekt vor GO eine prüfbare Äquivalenz genehmigen: ein
korrelierter Thread/Vorgang, Trigger/Resolve darin und vollständige Suche nach
zusätzlichen Vorgängen. Ohne diese Semantik ist „kein zweiter Incident“ nicht
belegbar: vorab NO-GO, bei nachträglich fehlender Evidence INCONCLUSIVE.

## Human Response, Messung und Eskalation

ACK zulässig über authentifizierte Provider-ACK, authentifizierte Kanalantwort
`TEST ACK <Key>` oder vorab genehmigten Rückruf über verifizierten Kontaktweg
mit zeitnaher Human-Attestation und Observerbeleg. Resolve-Bestätigung:
`TEST RESOLVE RECEIVED <Key>`. Displayname, Screenshot ohne Herkunft oder
lokaler Auditrecord beweisen keine Identität. Seen braucht eigenen Beleg;
ACK-Zeit ist kein rekonstruierter früherer Lesezeitpunkt. Kontaktdaten bleiben
im geschützten Verzeichnis. **Definierte Response = dokumentierte Diagnose des
Test-Heartbeats**, ACK allein ist noch keine Diagnose oder Reparatur.

| Metrik                               | Berechnung aus tatsächlichen UTC-Zeitpunkten                                   |
| ------------------------------------ | ------------------------------------------------------------------------------ |
| Trigger → Receipt                    | externalReceivedAtUtc − notificationDispatchedAtUtc                            |
| Detection → Receipt                  | externalReceivedAtUtc − detectedAtUtc                                          |
| Trigger → ACK                        | humanAcknowledgedAtUtc − notificationDispatchedAtUtc                           |
| Receipt → ACK                        | humanAcknowledgedAtUtc − externalReceivedAtUtc                                 |
| Trigger → Response                   | diagnosticActionAtUtc − notificationDispatchedAtUtc                            |
| ACK → Response / Reparatur           | diagnosticActionAtUtc bzw. recoveryActionStartedAtUtc − humanAcknowledgedAtUtc |
| Incident → Detection / ACK / Healthy | jeweiliges Ende − incidentInjectedAtUtc                                        |
| Reparatur → Healthy                  | healthyAgainAtUtc − recoveryActionStartedAtUtc                                 |
| Resolve → Receipt / Bestätigung      | resolveReceivedAtUtc bzw. resolveHumanConfirmedAtUtc − resolveDispatchedAtUtc  |

Vor GO numerische Fristen und Bezugspunkte genehmigen. Vorschläge T2–T6 sind
keine Freigabe: Detection→Receipt 120 s, Receipt→ACK 300 s, ACK→Reparatur 300 s,
Reparatur→Healthy 180 s. Zusätzlich ACK→Diagnose, Resolve→Receipt/Bestätigung,
maximale Gesamtdauer, Backup-Antwortfrist und Nachbeobachtung festlegen.
Keine impliziten Defaults oder SLA. Fehlende Messungen=null; Unsicherheit beider
Endpunkte addieren und gegen genehmigtes Testziel prüfen. Capture- und Ereigniszeit
trennen; negative/unklare Intervalle ergeben keinen Timing-PASS.

Observer überwacht Fristen. Fehlender Receipt bis zur genehmigten Frist:
Lead informieren, Route einmal read-only prüfen, kein Blind-Retry. Receipt
vorhanden, aber ACK-/Diagnosefrist überschritten: Lead aktiviert den vorab
genehmigten Backup-/Eskalationsweg mit TEST und gleichem Key. Grund, Zeitpunkt,
Empfängerref und Antwort separat erfassen. Keine Backup-Antwort bis Frist oder
Zeitfenster abgelaufen: Lead bricht ab. Backup-Erfolg löscht ursprünglichen
Fristfehler nicht. Keine improvisierte Ersatzadresse oder nicht freigegebene Nachricht.

## Fehlerfälle und Ergebnisregeln

| Fehlerfall                                         | Reaktion und Bewertung                                                                                                                                                        |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nachricht nicht zugestellt                         | Attempts/Fehler sichern, kein erfolgreicher ALERT. Bekannter Fehler FAILED; Timeout TIMEOUT_UNKNOWN, Readback statt Blind-Retry; fehlender Beleg INCONCLUSIVE                 |
| Empfänger antwortet nicht                          | Fristfehler, genehmigte Backup-Eskalation, bei weiterem Ausbleiben Abbruch; Providerannahme ist kein Human-PASS                                                               |
| Falscher Empfänger                                 | Weitere Dispatches sofort stoppen; Lead/Abbruchkontakt über genehmigten Weg informieren, Fehlrouting geschützt dokumentieren; FAILED, keine eigenmächtige Korrekturzustellung |
| Trigger vorhanden, Resolve fehlt                   | Resolve-Gate FAILED bei Frist-/Transportfehler, INCONCLUSIVE bei unprüfbarer Evidence. Genehmigte manuelle Schließung nur Cleanup, kein erfolgreicher Resolve                 |
| Doppelter Alert                                    | Alle Message-/Incident-Refs/Attempts sichern; unerlaubte Duplikate oder zusätzlicher Incident FAILED. Genehmigte Reminder/Eskalation separat ausweisen                        |
| Falsche Severity/Priority                          | Vor Versand NO-GO; nach Versand FAILED, weitere Dispatches bis Leadentscheidung stoppen                                                                                       |
| Falscher Correlation-Key                           | Nicht als ACK/Resolve des richtigen Incidents akzeptieren; FAILED, beide Vorgänge erhalten; keine Schlüssel nachträglich umschreiben                                          |
| Verspätete Benachrichtigung                        | Reale Zeiten erhalten; Testzielüberschreitung FAILED; nach Abbruch eintreffende Nachricht separat erfassen, kein neuer erfolgreicher Run                                      |
| Observer-/Clock-Ausfall oder Identitätsbeleg fehlt | Stoppen, letzten sicheren Zustand sichern; Timing/Human-Evidence INCONCLUSIVE, kein PASS                                                                                      |

Diese Fehler nicht absichtlich gegen reale Empfänger injizieren, sofern nicht
gesondert genehmigt. Bei Abbruch keine weiteren normalen Dispatches; dedizierten
Heartbeat sichern, Observer/Evidence bis genehmigtem Nachbeobachtungsende erhalten.
Extern offenen Test-Incident nur über genehmigten Abbruch-/Cleanup-Weg behandeln;
kein falscher Healthy-Resolve ohne Reparatur. Nach Versandfenster nur gesondert
freigegebene Cleanup-Kommunikation. Wiederholung: neuer Run/Key und erneutes GO.

## Abschluss

Basisevidence v1 und Drill-Ergänzung gemeinsam prüfen: sämtliche Attempts,
externen Receipts, Identity/Seen/ACK/Diagnose, FAILED nach ACK, Reparatur und
zwei Healthy-Beobachtungen, Resolve samt Human-Bestätigung, Incidentanzahl,
Nachbeobachtung, Cleanup und unabhängiger Review. Providerannahme, externer
Receipt und menschlicher Empfang sind getrennte Ereignisse.
PASS erst nach realer genehmigter Ausführung und allen Pflichtgates samt
genehmigten Testzielen. Lokale Tests ersetzen keine fehlenden externen Belege.
Ein späterer Human-PASS schließt Gesamtstatus und RPO/RTO nicht automatisch.

## Persistente lokale Wiederaufnahme

Run-State v1 liegt pro Run unter .local/oncall-drill/<run-id>/checkpoints als verkettete, unveränderliche Revisionen. Jede Revision bindet Schema- und State-Version, Run-/Drill-ID, DRY_RUN, Provider, Environment, Correlation-Key, Phase, abgeschlossene Phasen, Zeitstempel, synthetic/real-Klassifikation, Evidence-Status, Terminalstatus, Fehlercode und Resume-Metadaten. Audit-Bytes und SHA-256 werden gebunden. Dies ist Manipulationserkennung, keine Signatur und kein Schutz gegen absichtliche Neuerstellung durch lokale Schreibberechtigte. Credentials werden nicht gespeichert.

Befehle: pnpm drill:oncall:status -- <run-id>; pnpm drill:oncall:resume -- <run-id>; pnpm drill:oncall:cleanup -- <run-id> --discard-local.

Der normale Befehl `pnpm drill:oncall` setzt nie fort. Resume bindet denselben Run, Provider, Environment, Mode und Correlation-Key. Dispatch-Intent wird vor Transport checkpointed; bei unklarem Versand liest Resume den gespeicherten lokalen Provider-Receipt und prüft Payload-Hash, Aktion und Key. Bei fehlendem oder abweichendem Receipt wird fail-closed abgebrochen. ACK-Evidence kann nur als synthetic_human_ack reconciled werden. Finalisierte Evidence bleibt erhalten, außer --discard-finalized-local wird explizit verwendet. Ein nach Prozessabbruch verbleibendes Lock-Gate blockiert den Run zur lokalen Prüfung.

## SMTP-Implementierung, lokal validiert am 16.11.2026

Der [SMTP-Kanal](email-human-drill-channel.md) ist implementiert; die vorherige technische Komplettsperre wird fuer diesen Provider durch Run-State-, Allowlist-, Zeitfenster- und Versand-Gates ersetzt. **Dies ist kein Versandauftrag.** `DRY_RUN` und die bestehenden lokalen CLI-Befehle bleiben Standard. Die alte CLI nimmt weiterhin keinen Live-Versandauftrag entgegen.

Vor einem separat genehmigten echten Lauf fehlen noch der bestaetigte SMTP-Host/Port/TLS-Modus, Secret-Injection fuer SMTP-Benutzer/Passwort, verifizierte Absenderberechtigung und Empfaengerzuordnung, die konkrete Drill-/Correlation-ID sowie eine ausdrueckliche Versandfreigabe im neuen Run-State. Das historische, abgelaufene Fenster ist 16.11.2026, 10:00 bis 10:30 Europe/Berlin (09:00 bis 09:30 UTC, Ende exklusiv); ausserhalb wird jede Sendung verweigert. Ein abgelaufenes Fenster erfordert neue Freigabe und versionierte Planung.

`pnpm drill:oncall:email:preflight` prueft Konfiguration ohne DNS, Verbindung oder Nachricht. Der konkrete spaetere Live-Aufruf verwendet `createSmtpEmailProvider({store, env})` und den bestehenden `OnCallDrill` mit `mode: LIVE_DRILL`, `environment: drill` und persistierter `liveApproval`. Diese Aufgabe erzeugt keinen solchen freigegebenen Lauf. Die vollstaendige Gate-/Environment-Spezifikation steht im Kanaldokument.

Bei unklarem SMTP-Ergebnis: keine Wiederholung, keine Loeschung der Reservierung, Operator Review anhand der Message-ID und serverseitiger Nachweise. Erfolgreiche SMTP-Annahme ist kein ACK. Echte Primary-Antwort und Identitaet werden manuell mit Evidence-Referenz dokumentiert; `synthetic_human_ack` ist in LIVE_DRILL gesperrt. Eskalation bleibt ein ausdruecklicher Operator-Schritt nach fuenf Minuten; ohne rechtzeitigen Primary ACK gibt es keinen erfolgreichen Abschluss des bisherigen Runner-Ablaufs.

Aktueller Absender ist `alerts@alerts.meterwerk.store`; Primary und Backup bleiben unveraendert. Die unterschiedlichen Absender-/Backup-Adressen ergeben `backup_independent=true`; organisatorische oder Provider-Unabhaengigkeit ist damit nicht nachgewiesen. Es gibt kein neues freigegebenes Live-Zeitfenster. Keine externe E-Mail, kein externer SMTP-Aufruf, kein Push, Deployment oder Production-/Staging-Eingriff erfolgte bei der Implementierung.

EXTERNAL EMAIL TRANSPORT IMPLEMENTATION: LOCALLY VALIDATED

HUMAN EXTERNAL NOTIFICATION / ON-CALL: PENDING REAL HUMAN DRILL

PHASE 3 OPERATIONAL ACCEPTANCE: PENDING EXTERNAL VALIDATION
