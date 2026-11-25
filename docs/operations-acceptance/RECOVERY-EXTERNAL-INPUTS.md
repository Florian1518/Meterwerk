# Staging recovery: verbleibende externe Inputs

Run-State: `staging-recovery-run-state.json`, weiterhin `BLOCKED / NOT_EXECUTED`.
Die Pfade unten sind die fehlenden Pflichtwerte des validate-only Preflights.
Alle Referenzen und SHA-256-Werte lokaler Verfahren zeigen auf versionierte
Dateien; diese Dateien ersetzen keine providergebundenen Befehle oder reale
Nachweise. `candidateSha` bleibt offen, weil kein Phase-3-Dokument einen
konkreten, für diesen Recovery-Lauf freigegebenen Release-Kandidaten benennt.
`planRevisionSha=f2a89d188dde37cf434aee21585be0f8e43b7812` ist der HEAD, in dem
das Recovery Execution Package in seiner vorliegenden Revision aufgenommen
wurde. Die lokale Run-ID bezeichnet ausschließlich die Vorbereitung.

## Recovery Source

| Exakte Feldpfade                                                                                                                                                                                           | Lieferant                                 | Warum extern                                                                                                              | Closure                                        |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `plan.candidateSha`                                                                                                                                                                                        | Phase-3 Release-/Change Owner             | Muss den tatsächlich für Staging und Restore genehmigten Code-Stand auswählen; historische Test-SHAs sind keine Freigabe. | Blockiert Ausführung und Phase-3-Closure.      |
| `plan.source.providerRef`, `plan.source.accountRef`, `plan.source.regionRef`, `plan.source.resourceRef`, `plan.source.versionRef`                                                                          | Backup-/Staging-Provider Owner            | Echte Provider-, Konto-, Regions-, Backup- und unveränderliche Versionsidentität.                                         | Blockiert Ausführung und Closure.              |
| `plan.source.manifest.ref`, `plan.source.manifest.sha256`, `plan.source.archiveSha256`, `plan.source.sizeBytes`                                                                                            | Backup-Verantwortliche Person / Provider  | Tatsächliches Manifest, Archivdigest und Größe müssen aus der ausgewählten Backup-Version ermittelt werden.               | Blockiert Ausführung und Closure.              |
| `plan.source.backupAtUtc`, `plan.source.selectedRecoveryPointAtUtc`                                                                                                                                        | Backup-System / Provider Owner            | Reale Aufnahme- und Recovery-Point-Zeitpunkte; nicht aus einem Runbook ableitbar.                                         | Blockiert Ausführung und Closure.              |
| `plan.source.commitJournalRef`, `plan.source.clientAckJournalRef`                                                                                                                                          | Datenbank-/Anwendungsbetrieb              | Journale belegen den lückenlosen bestätigten Datenstand und sind nötig, um das reale RPO zu messen.                       | Blockiert Ausführung und RPO-/Phase-3-Closure. |
| `plan.source.encryptionKeyRef`                                                                                                                                                                             | Secret-/Key-Owner                         | Referenz auf den realen Schlüsselzugriff, niemals ein lokaler Dummy oder Schlüsselinhalt.                                 | Blockiert Ausführung und Closure.              |
| `plan.source.verificationEvidence.ref`, `plan.source.verificationEvidence.sha256`, `plan.source.verifiedAtUtc`, `plan.source.integrityVerified`, `plan.source.encrypted`, `plan.source.customerDataAbsent` | Backup-Operator und unabhängiger Reviewer | Reale Integritäts-, Verschlüsselungs-, Inhalts- und Prüfzeitnachweise für genau diese Quelle.                             | Blockiert Ausführung und Closure.              |

## Isolated Target

| Exakte Feldpfade                                                                                                                                                                                                                                                                  | Lieferant                              | Warum extern                                                                                                                 | Closure                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `plan.target.targetRef`, `plan.target.hostRef`, `plan.target.accountRef`, `plan.target.regionRef`, `plan.target.projectName`, `plan.target.databaseName`, `plan.target.databaseHostRef`, `plan.target.attachmentTargetRef`, `plan.target.mqttTargetRef`, `plan.target.networkRef` | Infrastruktur-/Staging Owner           | Namen und IDs müssen zu tatsächlich separat bereitgestellten Nicht-Produktionsressourcen passen.                             | Blockiert Ausführung und Closure. |
| `plan.target.activeStagingTargetRef`, `plan.target.productionTargetRef`                                                                                                                                                                                                           | Infrastruktur Owner                    | Referenzen sind für Kollisions- und Zugriffsausschluss erforderlich; keine aktiven Ziele werden angenommen oder abgefragt.   | Blockiert Ausführung und Closure. |
| `plan.target.isolated`, `plan.target.dedicatedHost`, `plan.target.emptyDatabaseConfirmed`, `plan.target.trafficClosed`, `plan.target.productionAccessDenied`, `plan.target.activeStagingAccessDenied`, `plan.target.outboundNotificationsDenied`                                  | Target Operator; unabhängiger Reviewer | Dies sind beobachtete Eigenschaften des realen Ziels, keine bloßen Planvorgaben.                                             | Blockiert Ausführung und Closure. |
| `plan.target.inventoryEvidence.ref`, `plan.target.inventoryEvidence.sha256`, `plan.target.isolationEvidence.ref`, `plan.target.isolationEvidence.sha256`, `plan.target.configuration.ref`, `plan.target.configuration.sha256`, `plan.target.configurationReviewRef`               | Target Operator und Reviewer           | Inventar-, Isolations- und Konfigurationsbelege müssen genau das reale Ziel binden.                                          | Blockiert Ausführung und Closure. |
| `plan.target.images.db`, `plan.target.images.web`, `plan.target.images.worker`, `plan.target.images.migration`, `plan.target.images.mqtt`                                                                                                                                         | Release Owner / Infrastruktur Owner    | Immutable Digests des ausgewählten Kandidaten; im Repository ist kein für diesen Recovery-Run genehmigter Satz nachgewiesen. | Blockiert Ausführung und Closure. |

## Temporary Principal / IONOS IAM

| Exakte Feldpfade                                                                                                                                                                               | Lieferant                                    | Warum extern                                                                                                                | Closure                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `plan.principal.principalRef`, `plan.principal.contractUserId`, `plan.principal.authorizationRef`                                                                                              | IONOS Contract-/IAM Owner und Security       | Reale Identität, insbesondere ContractUserId, plus erteilte Autorisierung fehlen; keine Rechtevergabe wird lokal simuliert. | Blockiert IAM und Recovery-Closure. |
| `plan.principal.startsAtUtc`, `plan.principal.expiresAtUtc`                                                                                                                                    | IAM Owner / Change Owner                     | Temporäre Laufzeit muss mit dem genehmigten Ausführungsfenster übereinstimmen.                                              | Blockiert Ausführung und Closure.   |
| `plan.principal.sourceResourceRef`, `plan.principal.targetResourceRef`                                                                                                                         | IAM Owner                                    | Provider-Bindung auf genau die genehmigte Quelle und das isolierte Ziel.                                                    | Blockiert Ausführung und Closure.   |
| `plan.principal.providerPermissionMapping.ref`, `plan.principal.providerPermissionMapping.sha256`, `plan.principal.leastPrivilegeEvidence.ref`, `plan.principal.leastPrivilegeEvidence.sha256` | IAM Owner und unabhängiger Security Reviewer | Providerrechte-Zuordnung und positive/negative Least-Privilege-Prüfungen müssen real belegt sein.                           | Blockiert IAM und Recovery-Closure. |
| `plan.principal.auditDestinationRef`, `plan.principal.revocationProcedureRef`                                                                                                                  | IAM/Security Owner                           | Echtes Audit-Ziel und ausführbarer Widerrufsweg sind provider-/kontospezifisch.                                             | Blockiert Ausführung und Closure.   |

Die lokalen `temporary`, `admin`, `productionAccess`, `defaultCredentials`,
`auditEnabled` und Capability-Listen sind normative Sollvorgaben, keine
Behauptung, dass IONOS diese Rechte erteilt hat.

## Roles

| Exakte Feldpfade                                                                                                                                                                                                                                                                             | Lieferant                                                       | Warum extern                                                                                                                                      | Closure                           |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `plan.operation.changeOwnerRef`, `plan.operation.operatorRef`, `plan.operation.reviewerRef`, `plan.operation.observerRef`                                                                                                                                                                    | Verantwortliche Betriebsorganisation                            | Namentliche bzw. genehmigte Actor-Referenzen und unabhängiger Reviewer müssen für den realen Lauf zugewiesen werden.                              | Blockiert Ausführung und Closure. |
| `plan.operation.cleanupInventoryRef`, `plan.operation.evidenceStoreRef`, `plan.operation.accessPolicyRef`, `plan.operation.retentionDays`                                                                                                                                                    | Betriebs-/Evidence-Owner                                        | Reales Cleanup-Inventar, genehmigter Evidence Store, dessen Zugriffsregel und bestätigte Aufbewahrungsdauer.                                      | Blockiert Ausführung und Closure. |
| Für jede Phase `SOURCE_VALIDATION`, `TARGET_VALIDATION`, `RESTORE_START`, `RESTORE_COMPLETION`, `SCHEMA_MIGRATION`, `APPLICATION_CONNECTIVITY`, `INTEGRITY_VALIDATION`, `BUSINESS_VALIDATION`, `CLEANUP`: `plan.operation.commands.<PHASE>.ref` und `plan.operation.commands.<PHASE>.sha256` | jeweilige Provider-/Recovery Operatoren, durch Reviewer geprüft | Gehashte, zielgebundene ausführbare Befehlsdateien existieren lokal nicht. Lokale Runbooks sind absichtlich keine ausführbaren Providerkommandos. | Blockiert Ausführung und Closure. |

## Execution Window

| Exakte Feldpfade                                                              | Lieferant                    | Warum extern                                                                                                                  | Closure                                        |
| ----------------------------------------------------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `plan.operation.windowStartAtUtc`, `plan.operation.windowEndAtUtc`            | Change Owner                 | Tatsächliches genehmigtes UTC-Fenster ist laufbezogen und muss Freigaben sowie Principal-Laufzeit abdecken.                   | Blockiert Ausführung und Closure.              |
| `plan.operation.stabilitySeconds`, `plan.operation.maximumClockUncertaintyMs` | Change Owner / RPO-RTO Owner | Lokale Dokumente nennen nur Vorschläge; konkrete Grenzwerte sind nicht als akzeptierte Run-Parameter festgelegt.              | Blockiert Ausführung und RTO-/Phase-3-Closure. |
| `plan.operation.provisioningScope`                                            | Change Owner / RPO-RTO Owner | Es muss entschieden und freigegeben werden, ob Zielbereitstellung ab Incident T0 mitzählt.                                    | Blockiert RTO-Messung und Closure.             |
| `plan.operation.clockEvidence.ref`, `plan.operation.clockEvidence.sha256`     | Operator / Evidence Store    | Zeitunsicherheit muss für den realen Lauf mit tatsächlich erfasster Clock-Evidence nachgewiesen werden.                       | Blockiert Messung und Closure.                 |
| `plan.operation.loadProfile.ref`, `plan.operation.loadProfile.sha256`         | Service Owner / Reviewer     | Kein freigegebenes reales Lastprofil ist im Repository vorhanden; es darf nicht synthetisch als reale Last ausgegeben werden. | Blockiert Business-/RTO-Bewertung und Closure. |

## Approvals

| Exakte Feldpfade                                                                                                                                                                          | Lieferant                         | Warum extern                                                                                                               | Closure                           |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Für jedes `a` aus `source`, `target`, `principal`, `change`, `cleanup`, `reviewer`: `approvals.a.ref`, `approvals.a.approvedByRef`, `approvals.a.approvedAtUtc`, `approvals.a.planSha256` | jeweilige benannte approver Rolle | Sechs reale, zeitlich gültige und an den unveränderten Planhash gebundene Freigaben; keine lokale Ableitung oder Signatur. | Blockiert Ausführung und Closure. |

## Evidence Store

Der konkrete Store, Zugriffsschutz und Retention werden über
`plan.operation.evidenceStoreRef`, `plan.operation.accessPolicyRef`,
`plan.operation.retentionDays` geliefert (siehe **Roles**). Freigabe und Reviewer
müssen ebenfalls nachgewiesen sein (siehe **Approvals**). Ohne zugänglichen,
genehmigten und aufbewahrungsfähigen Store dürfen keine Provider-Rohbelege
gesammelt werden. Closure: blockiert.

## RPO/RTO Real Measurement

Noch nicht vorhandene Messfelder sind absichtlich nicht mit fiktiven Werten
belegt. Nach Source-/Target-Freigabe müssen die tatsächlichen Zeitpunkte und
Journale im Run-Evidence-Paket erfasst werden. Die Messverfahren sind in
`RPO-RTO-PLAN.md` und `RECOVERY-EXECUTION-PACKAGE.md` gehasht referenziert; die
folgenden Werte stammen ausschließlich aus einer realen Wiederherstellung:

- RPO: `measurements.incidentReferenceAtUtc` minus
  `measurements.restoredFrontierAtUtc`; Frontier aus lückenlosem Commit-/ACK-
  Journal plus Restore-Abfrage; Unsicherheiten und verlorene bestätigte Probes
  separat erfassen.
- RTO: `measurements.businessRestoredAtUtc` minus
  `measurements.incidentReferenceAtUtc`. Provisionierung, Wartezeit, Restore,
  Migration, Start, Checks und genehmigte Stabilität zählen; Cleanup separat.
- Reale Zeit-/Prüffelder: `measurements.incidentReferenceAtUtc`,
  `measurements.restoredFrontierAtUtc`, `measurements.restoreStartedAtUtc`,
  `measurements.restoreCompletedAtUtc`, `measurements.applicationReadyAtUtc`,
  `measurements.integrityCompletedAtUtc`,
  `measurements.businessValidatedAtUtc`,
  `measurements.stabilityStartedAtUtc`,
  `measurements.businessRestoredAtUtc`, `measurements.cleanupStartedAtUtc`,
  `measurements.cleanupCompletedAtUtc`, `measurements.clockUncertaintyMs` und
  `measurements.lostAcknowledgedProbeCount`.
- Reale RPO-/RTO-Belege: `measurements.referenceEvidence`,
  `measurements.frontierEvidence`,
  `measurements.acknowledgedProbeEvidence`,
  `measurements.restorationEvidence` und `measurements.clockEvidence`, jeweils
  mit Referenz und SHA-256. Diese Werte entstehen erst bei realer Messung.
- `plan.operation.rpoTargetSeconds=300` und
  `plan.operation.rtoTargetSeconds=14400` sind Testziele, keine Messwerte oder
  Acceptance. RPO/RTO bleiben bis zu realer Evidence `PENDING`.

Damit verbleibt kein lokaler Pflichtwert, der ohne Tatsachenannahme sicher
ergänzt werden könnte. Der Operator-Preflight bleibt offline und lesend:

```sh
node scripts/staging-recovery-preflight.mjs --validate-only docs/operations-acceptance/staging-recovery-run-state.json
```

Erwartung vor externen Inputs: `BLOCKED / NOT_EXECUTED`. **NO EXTERNAL REQUEST.
NO RECOVERY EXECUTED.**
