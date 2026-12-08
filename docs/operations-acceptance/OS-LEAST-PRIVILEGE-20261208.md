# OS Least Privilege / SSH Hardening Evidence — 2026-12-08

Scope: IONOS Staging VPS host notrust.me; operating-system administration only.

## Result

- OS Least Privilege: **PASSED**
- SSH Hardening: **PASSED**
- Administrative account: meterwerk-admin
- Sudo validation: **PASSED**
- SSH public-key login: **PASSED**
- SSH password login: **DISABLED / DENIED**
- SSH root login: **DISABLED / DENIED**

## Effective SSH configuration

- PermitRootLogin no
- PubkeyAuthentication yes
- PasswordAuthentication no
- KbdInteractiveAuthentication no

## Host evidence

- Evidence path: /opt/meterwerk-staging/backups/2026-12-08-os-least-privilege/evidence.txt
- SHA256: 0d1af38d417c7a73ba10f28f7c78b76dbd1b15496e6432309a49f7cc4962ef4a

## Scope boundary

IONOS ContractUserId is not applicable to this VPS operating-system administration scope.
This evidence does not assert or replace IONOS Object Storage / Recovery IAM least-privilege validation.
Provider storage principals, bucket permissions and recovery authorization remain separate acceptance concerns.
