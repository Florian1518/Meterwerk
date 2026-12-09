# Staging Recovery Preparation and Runbook

Aktueller Status und einzige externe Restpunktliste: [Gesamtbewertung](ASSESSMENT.md). Nachweisklassifizierung: [Evidence Index](EVIDENCE-INDEX.md).

**Preparation:** `READY` (procedure, local guards, and evidence format prepared).  
**Execution:** `BLOCKED – full Staging recovery not yet accepted`. A real IONOS offsite full-backup readback and isolated PostgreSQL 17 database restore passed on 2026-12-09; this closes only the DB/offsite sub-scope.
**IAM Least Privilege:** `BLOCKED – awaiting real IONOS ContractUserId`.

This is a non-production procedure. Production, customer data, hardware, IAM policy changes, and unapproved credentials are outside scope. A local/synthetic test proves only the local guard or restore component it exercised; it never changes Staging execution, RPO, RTO, or SLA status.

## Recovery boundary and required inputs

| Item              | Required before execution                                                                                                                                                                                                                                              | Boundary                                                                                                                                                                                                                                                                  |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recovery source   | Written approval naming the Staging source, provider/account/region, exact backup object and immutable version/snapshot, backup type, capture time, recovery point, manifest, SHA-256, byte size, encryption key reference, and last successful integrity verification | Source must be an approved non-production Staging source. No Production source or customer data.                                                                                                                                                                          |
| Recovery target   | Separate approved Staging account/resource/region, private database host, newly created empty database, attachment/object target, and isolation confirmation                                                                                                           | Never restore over the active database or reuse a production resource.                                                                                                                                                                                                    |
| Principal         | Named, expiring, approved identity and authorization/change reference with provider-specific source-read/decrypt and target-only create/write/start permissions                                                                                                        | Least scope and duration. No broad administrator credential; no invented IONOS ContractUserId. Database role is limited to the new target database.                                                                                                                       |
| Backup selection  | Select the newest intact backup whose recovery point meets the approved test target; verify manifest, version, checksum, encryption and archive before restore                                                                                                         | PITR is allowed only if the actual source has a verified base backup and complete WAL coverage through the selected UTC point. Existing Staging documentation says PITR is not configured; therefore full backup is the only candidate until the source proves otherwise. |
| Runtime artifacts | Same approved commit for migrations and application; immutable web/worker/migration image digests and migration inventory                                                                                                                                              | No mutable tags. No application/worker start before migration succeeds.                                                                                                                                                                                                   |
| Approvals         | Change record, source/target/principal approvals, maintenance window, rollback and cleanup approval, evidence location and retention owner                                                                                                                             | Evidence retained at least 90 days if that is the applicable approved operational target; storage/access must be approved.                                                                                                                                                |

Provider permission names must be mapped by the eventual provider owner; this runbook does not assert any IONOS role or API permission. `scripts/backup.ts` is deliberately local-test-only (`METERWERK_ENV=test`, loopback target, `meterwerk_restore_*`) and must not be used to restore to remote Staging. The staging backup snippet in `docs/STAGING.md` is preparation guidance, not proof that a real offsite backup or WAL archive exists.

## Local validate-only preflight

Das verbindliche [Recovery Execution Package](RECOVERY-EXECUTION-PACKAGE.md) ergänzt dieses Runbook mit v2-Run-State, vollständiger Feld-/Approval-Bindung, Operatorfolge und Evidence-/Messprüfung.

`node scripts/staging-recovery-preflight.mjs --validate-only docs/operations-acceptance/staging-recovery-run-state.json`

Der vorbereitete Zustand ist BLOCKED (Exitcode 2); die Ausgabe nennt alle strukturell fehlenden Inputs. Ein vollständiges, genehmigtes Paket im offenen Fenster ergibt READY FOR REAL RECOVERY, weiterhin NOT_EXECUTED. Rein lokale Attestierungsprüfung, kein Providerzugriff oder Restore. Alte v1-Pläne werden abgelehnt. Keine Credentials oder Verbindungs-URLs im Paket.

Wichtig: Der vorhandene verify-staging-config.mjs ist an die aktive Staging-Domain, DB und das Projekt gebunden. Er ist kein Recovery-Zielverifier. Für den realen Lauf ist die separate, gehashte und vom Reviewer geprüfte Recovery-Konfiguration aus dem Execution Package erforderlich.

## Operator sequence

1. Open a change record; name the incident/test scope `STAGING_RECOVERY`, record the operator and observer, UTC start, approved test targets (RPO ≤300 seconds and RTO ≤4 hours), evidence destination/retention, and abort authority. These are test targets, not contractual/SLA commitments.
2. Approve exact source, recovery point, destination, principal, rights, artifacts, maintenance window, rollback and cleanup. If any are missing, stop with execution `BLOCKED`.
3. Create the protected plan file outside the repository and run the validate-only preflight. Review its references against the approvals. Then review the separate recovery configuration and pinned image inventory on the approved dedicated host as specified in the Execution Package. No `docker compose config` output, environment dump, or secret-bearing command output may be retained.
4. Record the incident declaration timestamp (`T0`) and the business event/committed transaction reference used as the RPO point. Select the exact backup version. Run the provider's approved read-only metadata/checksum and decrypt/archive validation commands. Capture only redacted exit status and identifiers. Any mismatch, unavailable key, incomplete archive or unverified WAL coverage is a stop condition.
5. Confirm the target is isolated, empty, uniquely named and not connected to customer traffic. Preserve an inventory proving it was empty. Never use the production compose file or production endpoint.
6. Start only the isolated Staging database/required storage. Record restore start immediately before restore. Restore into the new database/volume using the approved provider procedure; capture exit status and restore end. Do not use the local-only `db:backup restore` command for remote Staging.
7. Check restored schema/migration baseline. Run the migration runner from the same approved commit against the new target only. Capture complete migration status and exit code. On any migration error, do not start web or workers.
8. Start dependencies, then workers, then web using the separately reviewed recovery configuration and approved immutable digests, never the active Staging project. Keep traffic closed. Record process and image identity without environment values.
9. Verify DB connection and application readiness, then integrity: schema/migration version; counts and stable checksums for approved non-sensitive synthetic fixture tables; foreign-key/orphan checks; attachment/object references and hashes; queue/lease state. Do not extract customer or personal data. Record queries, counts and results in redacted form.
10. Run the Staging smoke plan in `docs/STAGING.md` / `docs/STAGING-DEMO.md` with synthetic accounts and no hardware: HTTPS/private access, live/ready/build-info, login/session, tenant isolation/property grants, API, MQTT software gateway only, rules, worker progress, restart/reconnect, attachment read/write and audit. `pnpm smoke:staging` covers only live/ready/build-info; it is not the full smoke suite. Keep traffic closed until all critical checks pass and separately authorized.
11. Confirm healthy state and operator validation. Record the healthy timestamp, calculate RPO/RTO only from this run's actual references, and compare with the pre-approved test targets. Record cleanup start/end, exact resources removed or retained, and deletion approval. Cleanup must be scoped to resources created for this run; never delete the source. If evidence retention requires keeping the target, document its owner/expiry and access controls.
12. Close the change with reviewer sign-off and PASS/FAIL. Acknowledgement or operator sign-off cannot clear a failed health check. A failed check remains FAIL even if later cleanup succeeds.

### MQTT worker private-key permissions on recovered IONOS hosts

Before starting the MQTT worker, verify the actual UID/GID of the approved worker image and the
numeric group ownership and mode of the mounted MQTT client and receipt private keys.
Private keys must remain non-world-readable.

On the validated IONOS Staging host the worker runs as UID 101 / GID 102 while both private keys
are 0640 root:messagebus with host GID 101. The host-specific Compose overlay therefore supplies
that GID through `group_add` as an additional group for `mqtt-worker`.

Do not assume that numeric GID on a different recovery target. Resolve it from the restored key
files, configure only the required supplemental group, recreate the MQTT worker, and require a
successful MQTT subscription before proceeding.

A private-key EACCES, widened key permissions, or fallback to a root worker is an abort condition
until corrected.

## Health, integrity, success and abort criteria

Required health: database accepts authenticated query; migration status is complete; web readiness succeeds; required worker heartbeats/progress and MQTT mTLS software-only health succeed; no critical error or secret-leak finding. Required integrity: verified backup digest and manifest; expected migration revision; referential checks; approved synthetic record counts/checksums; attachment consistency; no unexpected production/customer data; audit trail complete. Required functional tests: the approved Staging smoke checklist passes with synthetic fixtures.

PASS requires every approved gate above, RPO ≤300 seconds and RTO ≤4 hours measured in this executed run, reviewer approval, and documented cleanup/retention disposition. Any missing timestamp, target not approved in advance, restore/migration failure, unverified archive, failed health/integrity/smoke test, target isolation doubt, secret/data exposure, or target exceeded is FAIL or ABORT; never downgrade a failure to PASS. If prerequisites are absent before execution, status is BLOCKED, not FAIL.

Abort immediately on wrong source/target/account/region, non-empty target, unexpected production/customer data, permission expansion, secret exposure, checksum/decryption/WAL/migration failure, health/integrity/smoke failure, or unclear rollback. Stop traffic and services, preserve redacted logs and evidence, keep source untouched, quarantine the failed target, and notify the approved owner through the authorized channel. Do not retry on the same partially restored database. A retry requires a newly approved empty target.

Rollback means keep traffic closed, stop web and workers, preserve the failed target for diagnosis, and remove only run-created temporary resources after explicit cleanup approval. There is no database rollback or destructive reset. If a previously healthy Staging service existed, restore its traffic only after the operator confirms it remains healthy; no cutover is part of this exercise.

## Evidence record

Create one access-controlled record per execution. Use UTC ISO-8601 timestamps and immutable resource/version references. Do not store passwords, tokens, private keys, connection URLs, customer data, or unredacted payloads. The template at `staging-recovery-evidence-template.json` starts as `NOT_EXECUTED` / `BLOCKED`; null fields are intentionally absent evidence, not mock values.

Required timeline: run start; incident declaration; selected backup/snapshot and recovery point; restore start/end and duration; first service-ready time; application-ready time; integrity and smoke test start/end/results; operator validation; healthy time; cleanup start/end/result; close time. RPO uses the actually restored and verified commit frontier against the approved incident/business reference, including missing acknowledged probes. The selected backup point alone is not proof of the restored frontier; record both selection and verified result with signed duration and clock uncertainty; RTO is `businessServiceRestoredAtUtc - incidentDeclaredAtUtc` (or the explicitly pre-approved earlier impairment start), including all required service, application, business, operator and stability checks. A service-ready timestamp alone is not the endpoint. The approval must specify the exact RTO endpoint before `T0`. Preserve raw evidence references and reviewer identity so another operator can recompute each metric. No estimate or technical synthetic timing may populate actual-measurement fields. Attach protected approval, source/commit-frontier, clock, stability and business-restoration records through evidenceRefs; the compact template is not a complete standalone proof. Full-backup evidence cannot close the separate WAL protection-lag requirements in the measurement plan.

## Status

| Gate                                | Status                                                                       | Evidence / next action                                                                                                                    |
| ----------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Local recovery controls and runbook | **STAGING RECOVERY PREPARATION: READY**                                      | Procedure, validate-only preflight and evidence schema prepared; local tests only.                                                        |
| Real Staging restore execution | **BLOCKED – DB/offsite sub-scope PASSED** | [2026-12-09 evidence](IONOS-OFFSITE-BACKUP-RESTORE-20261209.md) proves exact-version IONOS readback and isolated PostgreSQL 17 DB restore. Full approved Staging recovery, application/worker/MQTT/storage/business validation, RPO/RTO and reviewer approval remain required. |
| IAM Least Privilege                 | **IAM LEAST PRIVILEGE: BLOCKED – awaiting real IONOS ContractUserId**        | Remains unchanged; no substitute ID or privilege workaround.                                                                              |
| Operational RPO/RTO acceptance      | **PENDING**                                                                  | Requires actual approved Staging measurement and independent evidence review.                                                             |
