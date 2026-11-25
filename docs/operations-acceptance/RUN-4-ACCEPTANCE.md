# Run 4 – reale Human-On-Call-Acceptance

Stand: 25.11.2026 UTC. **Human External Notification / Human-On-Call Drill: PASSED.**

- Run-ID: `resend-20261124-ca1c9e93-ca20-471b-ab15-8712be6560d0`
- Correlation-ID: `drill:debfd782-8fc7-4777-8ecf-d043c79e11b1`
- phase: `COMPLETED`; terminal_status: `FINALIZED`; final_result: `PASS`.
- trigger_provider_accepted: `yes`; primary_ack: `yes`.
- escalation_provider_accepted: `no`; backup_ack: `no`.
- resolve_provider_accepted: `yes`; evidence_finalized: `yes`.
- `ONCALL_EMAIL_SEND=false` nach Abschluss laut Operatorübergabe.

Realer Ablauf laut Operatorübergabe: Resend-Trigger erfolgreich, Primary-Mail
real angekommen, echter Human ACK erfasst, Resolve erfolgreich, Evidence
finalisiert. Der unverändert gelesene letzte lokale Checkpoint bestätigt
Run-/Correlation-ID und COMPLETED / FINALIZED / PASS sowie Primary ACK
2026-11-24T08:34:00.000Z und Resolve 2026-11-24T08:39:21.847Z.
Providerannahme allein wird nicht mit menschlichem Empfang gleichgesetzt.

Originalablage: `.local/oncall-drill/resend-20261124-ca1c9e93-ca20-471b-ab15-8712be6560d0/`
mit audit.jsonl, checkpoints/ und resend/. Die private lokale Evidence bleibt
unverändert und ignoriert. Dieser Bericht ersetzt keine Originalartefakte.
Die [Vorbereitung](run4-preparation/README.md) beschreibt den historischen
Zustand vor der Live-Ausführung und bleibt unverändert.

## Erhaltene Operational Findings

| Run                                                     | Historisches Ergebnis / Finding                                                    | Code-/Operator-Verbesserung vor Run 4                                                                                      | Bewertung                                           |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| 1: resend-20261123-9533d9f7-6721-408b-8a42-009b5e57bfee | Late Primary ACK fälschlich terminalisiert; ABORTED / FAIL                         | Late ACK recoverable; explizite Eskalation/Backup-ACK-/Resolve-Führung und getrennte echte Empfangs-/ACK-Zeiten            | Finding behoben; Run bleibt negativ                 |
| 2: resend-20261123-6e190777-0b5b-4a2e-8d8e-d17d8de83fb6 | Timeout-Hierarchie: TIMEOUT_UNKNOWN / AMBIGUOUS; ABORTED / FAIL                    | Transport 10 s, Runner 12 s; Ambiguität bleibt fail closed, Operatorreview statt Retry                                     | Finding behoben; Run bleibt negativ                 |
| 3: resend-20261123-bfc8412a-73a2-4447-bd8d-f0a06efb1f7c | Fenster vor Abschluss abgelaufen; sauber WINDOW_EXPIRED_INCOMPLETE, ABORTED / FAIL | Begrenztes close-incomplete; frischer Run mit eigener Identität, genehmigtem einstündigem Fenster und klarer Operatorfolge | Finding behandelt; Run bleibt unvollständig/negativ |
| 4                                                       | Reale Primary-Kette FINALIZED / PASS                                               | Nach den Code-/Operator-Verbesserungen erfolgreich abgeschlossen                                                           | Erfolgreiche reale Acceptance-Evidence              |

Details: [Run 1](RESEND-DRILL-20261123.md), [Retry/Timeout](RESEND-RETRY-PREPARATION.md),
[Run-4-Vorbereitung und Regressionen](run4-preparation/README.md).
Findings aus Run 1–3 sind durch diese Verbesserungen behoben bzw. sauber behandelt;
die historischen Ergebnisse werden weder gelöscht noch rückwirkend hochgestuft.
Run 4 belegt keine real ausgeführte Eskalation/Backup-ACK, Recovery, RPO/RTO,
Hardware oder vertragliche SLA. [Gesamtstatus und Restpunkte](ASSESSMENT.md).

Diese Konsolidierung: **NO EXTERNAL REQUEST**, **NO EMAIL SENT**;
kein Deployment, Push oder Production-/Staging-Eingriff.
