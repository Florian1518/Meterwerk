# IONOS Staging Offsite Backup and Isolated Restore Evidence — 2026-12-09

## Result

**PASSED — real external offsite full-backup readback and isolated database restore sub-scope.**

This evidence proves the real Staging database backup path through IONOS Object Storage and back into an isolated PostgreSQL 17 restore target.

It does **not** close IAM Least Privilege, full Staging Recovery Execution, PITR/WAL recovery, operational RPO/RTO, application/worker/MQTT recovery, business smoke testing or final Operational Acceptance.

## Validated source

- Environment: Staging
- Source database: `meterwerk_staging`
- PostgreSQL server: `17.11`
- Backup tooling PostgreSQL client: `17.12`
- Meterwerk source commit: `17ec502d19d19cb078f41181b6abd7f7946e0cf2`
- Backup created UTC: `2026-12-09T11:57:00Z`
- Client-side encryption: `age`
- IONOS S3 server-side encryption: `AES256` / SSE-S3
- Bucket versioning: enabled

## IONOS objects

Bucket:

`meterwerk-offsite-backup-fesch`

Region:

`eu-central-3`

Endpoint:

`https://s3.eu-central-3.ionoscloud.com`

Encrypted backup object:

`meterwerk-backups/staging/staging-20261209T115700Z.age`

Backup VersionId:

`P6Nz8A.RaqcAlG70Gn-xvRBC1XoJqBt`

Manifest object:

`meterwerk-backups/staging/staging-20261209T115700Z.age.manifest.json`

Manifest VersionId:

`gXdHgx6JkinWL6r7N3an3kAzjkgGywx`

Encrypted backup size:

`465095 bytes`

Encrypted backup SHA-256:

`3606e18b0911bcaaf9d93729b6d76876dff11954e93f5f150ea7cf9ff6be5e81`

No credential, secret key, database password or private `age` identity is stored in this evidence.

## Executed validation

1. A real custom-format PostgreSQL dump of the Staging database was created.
2. The dump was encrypted client-side with `age`.
3. Backup and manifest were uploaded to IONOS Object Storage.
4. IONOS `head-object` confirmed `AES256` and non-null immutable VersionIds.
5. The local encrypted backup passed `scripts/backup.ts verify`.
6. The exact recorded backup and manifest versions were downloaded from IONOS.
7. SHA-256 of the downloaded encrypted backup exactly matched the original.
8. The downloaded copy passed `scripts/backup.ts verify`.
9. A temporary `postgres:17-alpine` instance was exposed only on `127.0.0.1:55432`.
10. `scripts/backup.ts restore` restored the downloaded copy into `meterwerk_restore_ionos_20261209`.
11. The restored database was queried successfully.
12. The restored database contained `50` completed Prisma migrations.
13. The temporary restore container and downloaded temporary files were removed.
14. AWS, database and restore environment variables were unset after the run.

Final operator output:

`=== IONOS END-TO-END RESTORE PASSED ===`

## Isolation and safety

The active Staging database was not overwritten or modified by the restore.

The restore guard was active with `METERWERK_ENV=test`, a `meterwerk_restore_*` target name and loopback-only PostgreSQL target.

The IONOS access used the existing Object Storage credential context from 2026-11-06. This proves working external storage transport and readback, but **does not prove least-privilege IAM**.

## Acceptance boundary

### PASSED

- real Staging full database backup
- client-side `age` encryption
- IONOS offsite upload
- SSE-S3 `AES256`
- IONOS object versioning
- exact-version remote readback
- encrypted-byte SHA-256 integrity
- manifest readback
- backup verification
- decryption
- isolated PostgreSQL 17 database restore
- restored migration inventory

### Still open

- IONOS IAM Least Privilege
- approved dedicated recovery principal
- full Staging recovery environment
- application readiness after recovery
- worker recovery
- MQTT/mTLS recovery
- attachment/storage recovery
- business/application smoke tests
- PITR/WAL operational recovery
- operational RPO measurement
- operational RTO measurement
- independent recovery reviewer approval
- final Phase 3 Operational Acceptance

Therefore:

**IONOS OFFSITE BACKUP + VERSIONED READBACK + ISOLATED DATABASE RESTORE: PASSED**

**FULL STAGING RECOVERY EXECUTION: NOT CLOSED**

**IAM LEAST PRIVILEGE: NOT CLOSED**

**PHASE 3 OPERATIONAL ACCEPTANCE: NOT CLOSED**
