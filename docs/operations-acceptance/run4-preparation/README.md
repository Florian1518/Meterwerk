# Run 4 ? Vorbereitung, keine Live-Ausf?hrung

- Run-/Drill-ID: `resend-20261124-ca1c9e93-ca20-471b-ab15-8712be6560d0`
- Correlation-ID: `drill:debfd782-8fc7-4777-8ecf-d043c79e11b1`
- Provider: Resend; Sender: alerts@alerts.meterwerk.store
- Primary: mahsa.serajian02@gmail.com
- Backup: mahsa.serajian@fesch-elektrotechnik.de
- Genehmigtes Fenster: **24.11.2026 09:30?10:30 Europe/Berlin**
- UTC: `2026-11-24T08:30:00.000Z` bis ausschlie?lich `2026-11-24T09:30:00.000Z`
- ACK-Frist: 300000 ms (5 Minuten).
- Initialzustand nach Status/Resume: **PRECHECK / IDLE / ACTIVE / NOT_EXECUTED**.
- Resend-Transport: 10000 ms; Runner: 12000 ms. Runner > Transport unver?ndert.
- **ONCALL_EMAIL_SEND=false**, **NO EXTERNAL REQUEST**, **NO EMAIL SENT**.

## Ablage und Bedienung

Die reale, frisch erzeugte Evidence liegt ausschlie?lich in
`.local/oncall-drill/resend-20261124-ca1c9e93-ca20-471b-ab15-8712be6560d0/`.
Sie wird nicht als Testfixture verwendet. Die versionierten Status- und Hashdateien
in diesem Verzeichnis dokumentieren die Vorbereitung; sie sind kein Live-Erfolgsnachweis.
Die lokale Laufzeit-Evidence bleibt entsprechend der bestehenden Ablagekonvention ignoriert.

Die CLI-Befehle `drill:oncall:operator:prepare` und
`drill:oncall:operator:bind-window` adressieren jetzt Run 4. Beide wurden bereits
angewendet; nicht erneut vorbereiten, kopieren oder zur?cksetzen. Die bestehenden
Funktions-Defaults f?r historische Tests bleiben kompatibel. Status und Resume:

`pnpm drill:oncall:operator:status -- resend-20261124-ca1c9e93-ca20-471b-ab15-8712be6560d0`

`pnpm drill:oncall:operator:resume -- resend-20261124-ca1c9e93-ca20-471b-ab15-8712be6560d0`

Die lokale Resend-Umgebung ?ber den vorhandenen Loader laden; keine Secrets in
Argumente oder Dokumente ?bernehmen. Der Loader verlangt den ausgeschalteten
Send-Schalter. Die Fensterfreigabe ist persistiert, erm?glicht bei send=false
aber keine Sendung. Approval und Trigger vor 09:30 bleiben fail closed.
Das neue Fenster ist an die exakte Run-/Correlation-ID und Freigabereferenz gebunden.
Es gilt nicht f?r Run 1?3. Nach Fensterende sperren die Versand-Gates weiterhin.

ACK-Eingaben: tats?chlicher Empfangszeitpunkt der Trigger-Mail UTC als ISO-8601,
tats?chlicher Human-ACK-Zeitpunkt UTC als ISO-8601 und Evidence-Referenz separat.
Keine Default-Zeitpunkte oder erfundenen Empfangs-/ACK-Nachweise. Sp?ter Primary ACK
bleibt recoverable; Eskalation erfordert die abgelaufene 5-Minuten-Frist und ein
noch offenes Live-Fenster. TIMEOUT_UNKNOWN bleibt mehrdeutig (AMBIGUOUS /
OPERATOR_REVIEW_REQUIRED), fail closed, ohne automatischen Retry. Duplicate Trigger
bleibt gesperrt. close-incomplete ist nur f?r seinen bestehenden begrenzten,
konsistenten Zustand nach Fensterablauf zul?ssig und endet ABORTED / FAIL.

## Offline-Validierung

196 Node-Tests bestanden, mit Netzwerk-Guard und ausschlie?lich injizierten
Request-Mocks f?r Live-Pfadtests. Die Prozessumgebung bleibt send=false;
send=true existiert nur in isolierten Testobjekten. Abgedeckt: Resend-Konfiguration,
Status, Resume, Approval und Trigger vor Fensterbeginn, normaler Trigger,
Primary ACK innerhalb 5 Minuten, recoverable Late ACK, Eskalation nach Fristablauf,
Backup ACK, Resolve, Finalize, close-incomplete nach Fensterablauf, Duplicate-
und Tamper-Schutz sowie TIMEOUT_UNKNOWN ohne Retry. Run 4 hat eigene Regressionen;
Run-1?3-IDs und fremde Correlation-IDs k?nnen sein Fenster nicht nutzen.

Der reale Resend-Preflight bestand offline mit der lokal vorhandenen Konfiguration.
Er pr?ft keine API-Key-G?ltigkeit, Domain-Verifizierung oder Zustellung.
Status und Resume des realen Run 4 bestanden ohne Versand; keine Live-Phase wurde ausgef?hrt.

57 Dateien der realen Runs 1?3 wurden vor und nach der Arbeit per SHA-256 verglichen.
Alle sind unver?ndert, alle drei RunStore-Ketten validieren und bleiben ABORTED / FAIL.
Run 3 beh?lt WINDOW_EXPIRED_INCOMPLETE. Die bereits vor Arbeitsbeginn vorhandenen
uncommitteten Run-1-Dateien bleiben au?erhalb dieses Commits.

Kein Push, kein Deployment, keine Production-/Staging-?nderung.

Weitere Projektpr?fungen: 566 Tests in 55 Dateien bestanden; Prisma-Generierung,
Typecheck, ESLint, Build, Prettier, beide Dokumentationspr?fungen und Secret-Scan
(0 Findings) bestanden. Generierung/Build verwendeten eine rein lokale Offline-URL
auf Port 1, ohne Datenbank?nderungen. Die allgemeine Testsuite lief mit einem Worker
au?erhalb der Windows-Sandbox; ausschlie?lich localhost wurde vor dem unver?nderten
Netzwerk-Guard auf 127.0.0.1 abgebildet, damit tempor?res Embedded Postgres erreichbar war.
Die separate test:integration-Kette wurde versucht und durch ihre Demo-Datenbank-
Schutzpr?fung blockiert: keine freigegebene SEED_DEMO-Konfiguration. Kein Seed,
keine Migration und kein Zugriff auf Production/Staging wurden ausgef?hrt.
