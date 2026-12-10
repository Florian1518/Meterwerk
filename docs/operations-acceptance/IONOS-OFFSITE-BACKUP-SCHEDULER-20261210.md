# IONOS Offsite Backup Scheduler Evidence – 2026-12-10

## Result

**UNATTENDED SCHEDULED OFFSITE BACKUP: PASSED**

The first unattended daily Staging backup executed successfully through the configured systemd timer on 2026-12-10.

This evidence closes only the scheduled automatic offsite-backup execution sub-scope. It does not close IAM Least Privilege, full Staging recovery, operational RPO/RTO, or Phase 3 Operational Acceptance.

## Schedule

- Timer: `meterwerk-staging-backup.timer`
- Service: `meterwerk-staging-backup.service`
- Schedule: daily at `02:00 UTC`
- Timer state after execution: `active (waiting)`
- Automatic trigger: `2026-12-10 02:00:00 UTC`
- Next scheduled trigger observed: `2026-12-11 02:00:00 UTC`

## Automatic service execution

The timer automatically triggered the backup service without operator interaction.

Observed service result:

- ExecStart: `/usr/local/sbin/meterwerk-staging-backup`
- Result: `status=0/SUCCESS`
- Start: `2026-12-10 02:00:00 UTC`
- Completion: `2026-12-10 02:00:05 UTC`
- Source SHA: `3ed7f5ab96f90617ccff73422241ad83ae9cc535`
- Backup target: `staging-20261210T020001Z.age`

The journal reported:

- `Meterwerk Staging backup starting`
- `Encrypted backup created and verified for offsite upload if configured`
- `Meterwerk Staging backup completed`
- systemd service deactivated successfully

## IONOS object evidence

Backup object:

- Key: `meterwerk-backups/staging/staging-20261210T020001Z.age`
- Size: `465093` bytes
- Server-side encryption: `AES256`
- VersionId: `dsLUeruMbvpba7gG9t1jTOlf084myx7`
- LastModified: `2026-12-10T02:00:02+00:00`

Manifest object:

- Key: `meterwerk-backups/staging/staging-20261210T020001Z.age.manifest.json`
- Size: `480` bytes
- Server-side encryption: `AES256`
- VersionId: `yxnQ4toJ7Hqhk1JcQGL7ZWqFmzALN1A`
- LastModified: `2026-12-10T02:00:03+00:00`

## Acceptance boundary

This run proves that the configured systemd timer can automatically:

1. trigger the Staging backup service,
2. create the encrypted database backup,
3. verify the backup locally,
4. upload the backup and manifest to the configured IONOS Object Storage bucket,
5. store both objects with SSE-S3 `AES256`,
6. create versioned remote objects,
7. finish successfully without operator interaction.

The previously validated version-specific IONOS readback and isolated PostgreSQL 17 restore remain documented separately in `IONOS-OFFSITE-BACKUP-RESTORE-20261209.md`.

The following remain open and are not claimed by this evidence:

- IONOS Storage/Recovery IAM Least Privilege
- full Staging application recovery
- worker/MQTT/storage/business recovery validation
- operational RPO measurement
- operational RTO measurement
- independent final recovery review
- Phase 3 Operational Acceptance