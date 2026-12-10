# IONOS IAM Least Privilege Blocker Evidence – 2026-12-10

## Result

**IONOS STORAGE/RECOVERY IAM LEAST PRIVILEGE: BLOCKED**

No Least-Privilege PASS is claimed.

The existing Object Storage credential remains operational and is currently used by the validated Staging offsite-backup scheduler. A separate restricted Object Storage principal could not yet be completed.

## Verified current state

The existing credential successfully accesses the Meterwerk offsite bucket and supports the validated backup workflow.

Bucket:

`meterwerk-offsite-backup-fesch`

Region:

`eu-central-3`

Verified bucket state:

- bucket reachable with existing credential
- bucket policy: not configured (`NoSuchBucketPolicy`)
- Public Access Block:
  - `BlockPublicAcls=true`
  - `IgnorePublicAcls=true`
  - `BlockPublicPolicy=true`
  - `RestrictPublicBuckets=true`
- bucket ACL grants the bucket owner `FULL_CONTROL`
- bucket versioning: `Enabled`
- MFA Delete: `Disabled`

These observations do not prove Least Privilege.

## Restricted-principal attempt

A separate non-admin Meterwerk backup user/role was prepared in the IONOS Cloud Panel.

The role has Object Storage permissions assigned.

Attempting to generate a new Object Storage access key for the restricted user failed in the IONOS Cloud Panel with an access-key creation error.

The Cloud Panel simultaneously displayed a maintenance notice indicating that some Cloud Panel functionality was restricted.

The evidence does not establish that the maintenance event caused the key-generation failure. It records only the observed state.

No existing access key was deleted, replaced or weakened.

## Acceptance boundary

The current working Object Storage credential must not be treated as Least-Privilege evidence.

The IAM acceptance gate remains blocked until a separate restricted principal can be created and tested.

Required closure evidence:

1. dedicated non-admin Object Storage principal,
2. dedicated access key for that principal,
3. bucket policy restricting access to the approved Meterwerk backup scope,
4. successful required backup/read operations,
5. denied access outside the approved prefix,
6. denied destructive or administrative operations not required by the backup workflow,
7. secret-free evidence of the positive and negative authorization tests,
8. replacement of the broad operational credential only after the restricted principal is proven functional.

## Operational safety

The existing validated daily offsite backup scheduler remains unchanged.

No production/staging credential was rotated as part of this blocked IAM attempt.

No bucket policy, ACL, versioning setting, timer or running Staging service was modified.