# Meterwerk

## Human-On-Call-Drill lokal validieren

Mit bereits installierten Abhängigkeiten: pnpm drill:oncall meldet DRY_RUN ohne
Versand. pnpm drill:oncall:validate führt die Offline-Tests und die vollständige
Loopback-Trigger/Receipt/ACK/Resolve-Kette aus. Keine Secrets oder Providerkonten
nötig. Evidence bleibt unter .local/oncall-drill. Nur synthetic_human_ack;
kein externer Human-Drill, kein ausführbarer Live-Modus.
[Bedienung und Grenzen](docs/operations-acceptance/HUMAN-ON-CALL-EXECUTION.md).

## Release 1.0.0

Die finale Meterwerk-1.0.0-Linie basiert auf dem real auf Staging validierten Code-Candidate
fc9dfb3c0d20aaf521da1a609aa7eb1862d52a4 und der anschließend ergänzten Operations-Dokumentation.
Der unterstützte finale Release läuft über master und verwendet ausschließlich immutable
Web-, Worker- und Migrations-Images aus derselben freigegebenen Git-Revision.

Auf Real-Staging wurden der vollständige Stand von 50 Migrationen, Web-Live/Ready,
MQTT-Ingestion einschließlich erfolgreicher Subscription, ein kontrollierter VPS-Neustart
sowie der externe HTTPS-/Basic-Auth-Pfad erfolgreich geprüft. Historische RC7-Nachweise
bleiben unverändert erhalten.

## Phase 2: Release Supply Chain

Der manuelle Releaseworkflow verwendet einen gemeinsamen Build-/Publishpfad mit
Digest-Manifest, verpflichtenden Image-SBOM-/CVE-/Malware-Gates und GitHub
OIDC-Attestations. Die spätere Promotion prüft `scripts/verify-promotion.mjs`
gegen einen explizit akzeptierten SHA und erzeugt ausschließlich Digest-Referenzen.
Startschritte, Policy und erfolgreiche Remote-Abnahme:
[Supply Chain Phase 2](docs/SUPPLY-CHAIN-PHASE-2.md).
Kein Production-Deployment. Der tägliche Vulnerability-Workflow ist auf `master` aktiv; manueller Run 41406700801 bestanden. Evidence: [Readiness-Abschluss](docs/SOFTWARE-READINESS-RC7.md).

## Release Candidate 1.0.0-rc.7

RC7 basiert auf der tatsächlichen RC5/Staging-Linie mit 49 historischen Migrationen und ergänzt ausschließlich SaaS Pricing als Migration 50. RC6 bleibt wegen seiner divergierenden Migrationslinie historisch und wird nicht bereitgestellt. Git-Herkunft, Prüfablauf und lokale Abnahme: [RC7-Release-Nachweis](docs/RELEASE-RC7.md).

Der reproduzierbare Upgrade-Test benötigt eine neue, leere lokale Acceptance-Datenbank: zunächst `node scripts/acceptance-local.mjs db`, dann `node scripts/acceptance-local.mjs upgrade rc7-upgrade scripts/acceptance-rc7-lineage.mjs`. Er setzt keine vorhandene Datenbank zurück. Die zusätzlich aktivierte Gateway-Browser-Suite benötigt nach dem synthetischen Seed einmalig `node scripts/acceptance-local.mjs test gateway-browser-fixture node_modules/tsx/dist/cli.mjs tests/helpers/gateway-browser-fixtures.ts`; anschließend `GATEWAY_PROVISIONING_E2E=true` in der Browser-Testumgebung setzen. User-Management verwendet weiterhin seinen eigenen isolierten Release-Runner.

Meterwerk ist eine mandantenfähige Webanwendung zur Verwaltung und Auswertung von Zählern für Strom, Wasser, Gas und Wärme. Sie umfasst Benutzer- und Tenantverwaltung, Messwerte, Dashboards und Analytics, Regeln/Alarme, Reports, Geräte/Gateways, WorkOrders, Support, Public API, Webhooks und Operations.

Die Anwendung basiert auf Next.js App Router, TypeScript, PostgreSQL und Prisma. Ein MQTT-Ingestion-Prozess und ein optionales Edge Gateway ergänzen den Webprozess. Die fachliche Wahrheit liegt in PostgreSQL; produktive Integrationen benötigen getrennte, sicher konfigurierte Infrastruktur.

## Kundenbenutzer verwalten

In **Kunden** (`/tenants`) und **Plattformverwaltung** führt die Aktion
**Benutzer verwalten** zum ausgewählten Kunden (`/users?tenantId=…`).
SUPER_ADMIN muss einen Kunden explizit auswählen; TENANT_ADMIN verwaltet über
**Benutzer** ausschließlich den eigenen Mandanten. MANAGER und USER haben keinen Zugriff.
**Benutzer anlegen** öffnet das Formular für Name, E-Mail, Kundenrolle, Passwort
(14–128 Zeichen) und Zugang (standardmäßig aktiv). Beim Bearbeiten bedeutet ein
leeres Passwort „beibehalten“. Der letzte aktive Kundenadministrator bleibt geschützt.
USER benötigen anschließend eine Liegenschaftsfreigabe auf derselben Seite.
Die Benutzerliste enthält alle Benutzer des Kunden und zeigt 20 pro Tabellenseite;
Suche und Sortierung erfolgen im Browser. Für sehr große Benutzerbestände ist
serverseitige Paginierung noch offen. Es sind keine neuen Migrationen erforderlich.

Isolierter Release-Gate nach `pnpm build`: `node tests/user-management-release.mjs`.
Er erstellt eine neue lokale PostgreSQL-Instanz auf Port 55451, wendet die 48
bestehenden Migrationen an und verwendet ausschließlich synthetische Seed-Daten
mit zufällig erzeugten Testzugängen. Anschließend laufen die vier Integrationstestsuiten
und der Playwright-Benutzerverwaltungsablauf auf Port 3107. Beide Prozesse werden
danach beendet; vorhandene Demo-Datenbanken bleiben unverändert. PostgreSQL-Testdateien
verbleiben zur Diagnose unter `.local/user-release-*` (nicht versioniert).

## Voraussetzungen

- Node.js 22.12 oder neuer
- pnpm 12.5.1 (Corepack kann die Version aus package.json verwenden)
- Git
- PostgreSQL lokal oder Docker Desktop / Docker Compose
- MQTT nur für Gateway-/MQTT-Tests; der einfache Webstart benötigt es nicht

## Lokal starten

In PowerShell oder CMD im Repository:

    corepack enable
    pnpm install --frozen-lockfile
    Copy-Item .env.example .env

In CMD entspricht der Dateikopiervorgang copy .env.example .env. Prüfe die vorhandene Datei und setze in einer nicht versionierten lokalen .env mindestens eine passende lokale DATABASE_URL, APP_URL=http://localhost:3000 und ein eigenes SESSION_SECRET. Vorhandene .env-Dateien nicht überschreiben. Für einen ausdrücklich gewünschten Seed folgen die Guards in [DEVELOPMENT.md](docs/DEVELOPMENT.md); kein automatisches Überschreiben bestehender Passwörter oder Daten.

Starte entweder pnpm db:local oder eine lokale Compose-Datenbank, nicht beides auf Port 5432:

    pnpm db:local

In einem zweiten Terminal:

    pnpm db:generate
    pnpm db:migrate
    pnpm dev

Web: http://localhost:3000. Health: /api/health/live und /api/health/ready. Der Readiness-Endpunkt bestätigt Datenbank und erforderliche Konfiguration, nicht alle externen Dienste.

## Tests und wichtige Befehle

    pnpm typecheck
    pnpm lint
    pnpm format:check
    pnpm test
    pnpm test:integration
    pnpm build
    pnpm acceptance:software
    pnpm docs:check
    pnpm docs:validate

Die Voraussetzungen einzelner Integration-, Browser-, Security-, DR- und Hardware-Simulationstests stehen in [TESTING.md](docs/TESTING.md). Für Demo-Umgebungen gibt es pnpm demo:seed, pnpm demo:reset, pnpm demo:verify und pnpm demo:verify-all; alle besitzen Environment-Schutz und benötigen passende Testdatenbank-Konfiguration.

## Staging, Demo und Hardwarestatus

Staging und Demo müssen Datenbank, MQTT, Storage, Mail, API-Schlüssel, Webhooks und Backup-Ziele strikt von Production trennen. Externes IONOS-Staging für `staging.fesch-elektrotechnik.de` verwendet gemeinsam `compose.staging.yaml` und `compose.staging.external.yaml`: Loopback-Web, privates MQTT/mTLS, externe Secrets und einen separaten Migration-Runner. Vorlagen liegen unter `infra/staging/`; `node scripts/verify-staging-config.mjs /absoluter/externer/pfad/staging.env --images` prüft die Konfiguration und die zuvor gepullten Image-Digests. Migrationen werden ausschließlich manuell im Profil `operations` ausgeführt. Neue Images müssen aus derselben freigegebenen Revision gebaut werden; Staging ist noch nicht end-to-end validiert. Startfolge, Zertifikate, Backups und verbleibende Betriebsfreigaben stehen in [STAGING.md](docs/STAGING.md) und [Known Limitations](docs/KNOWN-LIMITATIONS.md). Kein Deployment wird automatisch ausgelöst.

Softwareseitige Treiber, Simulatoren und Protokollverträge sind nicht gleich realer Hardwarevalidierung. Physische Modbus/RS485-, M-Bus-, W-MBus-, Pulse-, LoRaWAN- und Hersteller-API-Prüfungen stehen noch aus. Keine reale Hardware wird durch diesen lokalen Start verbunden.

## Dokumentation

- [Dokumentationsübersicht](docs/README.md)
- [Entwicklung](docs/DEVELOPMENT.md) · [Architektur](docs/ARCHITECTURE.md) · [Umgebungsvariablen](docs/ENVIRONMENT.md)
- [Deployment](docs/DEPLOYMENT.md) · [Operations](docs/OPERATIONS.md) · [Monitoring](docs/MONITORING.md) · [Backup/Restore](docs/BACKUP-RESTORE.md) · [Disaster Recovery](docs/DISASTER-RECOVERY.md)
- [Testing](docs/TESTING.md) · [Security](docs/SECURITY.md) · [Disaster Recovery](docs/DISASTER-RECOVERY.md)
- [Staging und Demo](docs/STAGING-DEMO.md) · [Capabilities](docs/CAPABILITIES.md) · [Known Limitations](docs/KNOWN-LIMITATIONS.md)
- [Software Acceptance](docs/SOFTWARE-ACCEPTANCE.md) · [RC Checklist](docs/checklists/RC-ACCEPTANCE-CHECKLIST.md) · [Acceptance Report](docs/acceptance/SOFTWARE-ACCEPTANCE-RESULT.md)

Der aktuelle Code- und Validierungsstatus ist in Dokumentation und CI-Workflow maßgeblich; nicht ausgeführte Provider-, Staging- oder Hardwaretests werden nicht als bestanden dargestellt.

Phase 5v verwendet isolierte lokale Acceptance-Datenbanken und Testbroker. Einstieg für den ursprünglichen Cluster: `node scripts/acceptance-local.mjs db`; Voraussetzungen stehen in [Software Acceptance](docs/SOFTWARE-ACCEPTANCE.md). Die Linux-Container-Abnahme und die Bereinigung des Worker-Images sind lokal bestanden: Runtime und SIGTERM jeweils 3/3, Image-SBOM und Secret-Scan zugeordnet. Das vorhandene Image startet `node --conditions=react-server dist/rules-worker.js`; MQTT und Rollout verwenden entsprechend ihre Bundles, Rollout zusätzlich `RUN_WORKER=true`. Datenbank, Broker und Secrets werden zur Laufzeit konfiguriert. Signing, CI auf finaler Revision und Staging bleiben ausstehend. Keine RC-Freigabe; siehe [Worker-Image-Nachlauf](docs/acceptance/WORKER-IMAGE-5EAE186.md).

Vor `pnpm db:migrate` den [unterstützten Baseline-Umfang](docs/MIGRATION-BASELINE.md) prüfen. Das Kommando führt einen lesenden Checksum-Preflight aus und bricht bei unbekannter Historie ab. Für isolierte DEMO/TEST-Umgebungen wählt SUPER_ADMIN unter `/platform-admin/demo` ausdrücklich einen synthetischen Demo-Mandanten; Apply, Refresh und NORMAL-Reset betreffen die Szenariofixtures. Kein Reset einer Bestandsdatenbank.

Der erste Administrator einer leeren externen Staging-Installation wird ausschließlich manuell mit `pnpm staging:create-admin` im Migrationsimage angelegt. Voraussetzungen, verdeckte stdin-Eingabe und absichtliche Sperre nach dem ersten Benutzer: [Staging-Operatoranleitung](docs/STAGING.md#einmaliger-erster-plattformadministrator). Kein Demo-Seed für Staging.

## Gateway-/Device-Sicherheitskorrekturen (Phase 1A)

Compliance und Gateway-Health verwenden dieselben PropertyGrants wie die
Geräteliste. Bei gemeinsam genutzten Gateways beziehen sich Geräteanzahl und
Command-Fehler und gerätebezogene Wartungsfenster nur auf freigegebene Geräte; Gateway-Betriebsdaten bleiben
gatewaybezogen. Administratoren und MANAGER behalten ihre bestehenden Leserechte.

DECOMMISSIONED ist terminal: Die Transaktion deaktiviert das Device, widerruft
aktive Device-Tokens, deaktiviert Modbus-Polling und storniert offene
PENDING-Modbus-Aufträge mit Audit. Die Ingestion lehnt stillgelegte Geräte ab.
Ein offline laufender Edge-Agent kann bereits autorisiertes Polling bis zum
nächsten Konfigurationskontakt fortsetzen; diese Daten werden nicht angenommen.
Gateway-Credentials und Broker-Identitäten werden dadurch nicht verändert.

Modbus START erfordert den abgeschlossenen ACTIVE-Inbetriebnahmestand,
completedAt, die Bestätigung der aktuellen Revision und der aktuellen Einheit
sowie ein verifiziertes Profil. Allgemeine Fleet-Commands, Rollout-Abschluss,
OTA und automatische Hardwareidentitäten bleiben Folgephasen.

Gezielte Prüfung: pnpm exec vitest run tests/gateway-device-security-db.test.ts.
Sie erstellt eine frische PostgreSQL-Testinstanz auf Loopback-Port 55453 mit
synthetischen Daten und den versionierten Migrationen, ohne bestehende Datenbanken oder .env zu
verwenden. Lizenzprüfungen und der Session-Actor werden im Service-Test injiziert;
es ist kein HTTP-/Hardwaretest. Testdateien bleiben unter .local zur Diagnose.

## Gateway-Provisioning-Grundlage (Phase 1C-A)

Gateways besitzen einen eigenen Lifecycle und eine zunächst optionale direkte
Liegenschaft. ONLINE/OFFLINE bleiben technische Kommunikationszustände. Die
Erweiterungsmigration `202610190001_gateway_provisioning_foundation` erhält alle
Bestandsdaten: keine automatische Property-Auswahl und keine ACTIVE-Freigabe.
Vorhandene `installedAt`-Werte sind unbestätigte Altmetadaten; neue Vorbereitungen
setzen kein Installationsdatum. Phase 1C-B ergänzt die nachweisgebundene Aktivierung; der manuelle Ablauf ist unten beschrieben.

Gatewayanlage, Property-Zuordnung und Gateway-Identitätsmutationen sind jetzt
SUPER_ADMIN-only. Seit Phase 1C-B benötigt jeder neue NEW-Datensatz eine direkte Property; Provisioning und neue Device-Zuordnungen benötigen eine
direkte Liegenschaft. Unveränderte Legacy-Zuordnungen bleiben nutzbar. Device-
Verwaltung für Kundenadministratoren bleibt innerhalb dieser Grenzen möglich.
Gateway-Imports und Device-Imports mit Gateway-Zuordnung werden bei Bestätigung
vollständig blockiert. Hierarchieverschiebungen mit Gateway-Geräten sind bis zu
einem eigenen Umzugsworkflow gesperrt. Es erfolgt keine automatische Umhängung.

DECOMMISSIONED sperrt die Gateway-Ingestion, widerruft Signaturcredentials,
storniert offene Commands und deaktiviert serverseitig Modbus-Polling atomar mit
Audit. Devices bleiben eigenständig. Kommunikationsidentitäten enthalten nur
öffentliche Inventarmetadaten; ein Widerruf wird als extern erforderlich erfasst.
**Keine automatische MQTT-/PKI-/CRL-/Broker-Sperrung und kein garantierter
Fernstopp eines offline laufenden Edge-Agenten.** Die SUPER_ADMIN-Oberfläche verwendet seit Phase 1C-B die direkten Property- und Lifecycle-Daten.

Gezielte Prüfung:
`pnpm exec vitest run tests/gateway-provisioning-db.test.ts tests/gateway-device-security-db.test.ts tests/gateway-admin-ui.test.ts`.
Der neue DB-Test verwendet einen frischen Loopback-Cluster auf Port 55454 mit
getrennten Fresh-/Upgrade-Datenbanken. Er migriert zunächst das Phase-1B-Schema,
legt mehrdeutige Legacy-Daten an und prüft deren unveränderten Erhalt beim Upgrade.
Keine vorhandene Datenbank, Hardware, Zertifikate oder MQTT-Verbindungen nötig.

## Manueller Gateway-Provisioningprozess (Phase 1C-B)

Unter „Gateways & Geräte“ wählt SUPER_ADMIN Kunde und dessen Liegenschaft,
Name, externe Gateway-ID, Hersteller und Modell. Neue Gateways sind NEW;
installedAt bleibt leer. Legacy-NULL wird als „Keine Liegenschaft zugeordnet“
angezeigt und nicht aus Devices abgeleitet. ONLINE/OFFLINE bleibt unabhängig
vom administrativen Lifecycle; ein Heartbeat aktiviert kein Gateway.

1. Provisionierung ausdrücklich starten (NEW/FAILED/MAINTENANCE → PROVISIONING).
2. Das Gateway erzeugt später seinen Ed25519 Private Key lokal. In Meterwerk
   ausschließlich den Public Key als SPKI-PEM registrieren. Die Antwort enthält
   Credential-ID und SHA-256-Fingerprint, keinen privaten Schlüssel.
3. Öffentliche MQTT-Zertifikatsmetadaten registrieren (CN = interne Gateway-ID).
   PKI und Brokerfreischaltung erfolgen extern/manuell. Erst danach deren
   tatsächliche Ausführung ausdrücklich in Meterwerk bestätigen.
4. Akzeptierten signierten Heartbeat empfangen und Installation vor Ort
   ausdrücklich bestätigen. Die Installation erhält Serverzeit und Audit;
   historische Installationsdaten allein reichen nicht aus.
5. Devices zuordnen und bestehende Geräte-/Modbus-Inbetriebnahme abschließen.
6. Die konkreten Schritte und Blocker prüfen und „Gateway aktivieren“ bestätigen.
   Der Server prüft alle Nachweise erneut in der Aktivierungstransaktion.

Readiness verlangt direkte Property, konsistente Stammdaten, PROVISIONING,
gültiges aktives Ed25519-Credential, gültige und extern freigeschaltete
Kommunikationsidentität, keinen unbestätigten Widerruf, bestätigte Installation,
geeignete Devices derselben Property und abgeschlossene Inbetriebnahme.
Modbus verlangt gültige Konfiguration, verifiziertes Katalogprofil, Messungsreview
der aktuellen Revision, bestätigte Nutzungseinheit, ACTIVE/completedAt und keine
ungeklärten Inbetriebnahmeaufträge der aktuellen Revision. Ein erfolgreicher
Einzelcommand genügt nicht. Andere Protokolle benötigen Device-Lifecycle ACTIVE.

firstContactAt bleibt historisch. Ein neuer Versuch benötigt zusätzlich ein
atomar geschriebenes Heartbeat-Auditereignis mit Serverzeit nach
provisioningStartedAt. lastSeenAt bleibt die akzeptierte Heartbeat-Zeit des
Geräts; sie wird nicht als alleiniger Server-Empfangsnachweis verwendet.
Aus MAINTENANCE ist deshalb keine direkte Aktivierung mehr vorgesehen.

Propertywechsel erfolgen nur im selben Tenant, in NEW/MAINTENANCE und ohne
Devices oder offene Commands. Das gilt auch für bisherige Legacy-NULL-Gateways.
Ein Wechsel entwertet Installation und Aktivierung; Messhistorie wird nicht
verschoben. Eine einfache Umhängung belegter Gateways wird abgelehnt.

Stilllegung ist terminal und sperrt die Anwendung, widerruft Signaturcredentials,
storniert offene Commands und deaktiviert serverseitiges Modbus-Polling. Devices
bleiben eigenständig. Externe Brokerwiderrufe müssen separat ausgeführt und
bestätigt werden; ohne diesen Nachweis besteht keine Aussage vollständiger Sperrung.

Die bisherigen HTTP-CREATE-/ROTATE-Aktionen für Gateway-Credentials sind
deaktiviert. Die Credential-Endpunkte erlauben nur noch Widerruf; neue
Signaturidentitäten werden über den Public-Key-Provisioningpfad registriert.
Private Keys werden weder durch die Plattform-API noch im Admin-Browser erzeugt.
Der lokale Demo-Seed `seed-edge.ts` ist separat auf `SEED_DEMO=true`, Nicht-
Produktion und Loopback-Datenbank beschränkt. Keine Hardware, MQTT-Verbindung,
Zertifikatsausstellung oder Broker-ACL-Änderung wird ausgelöst.

## Technisch bestätigte Modbus-Inbetriebnahme

Der 9-Schritte-Assistent gibt Messwertprüfung, Nutzungseinheitsbestätigung und Abschluss erst nach serverseitiger Verifikation frei. Ein angelegter oder abgelaufener Gateway-Auftrag ist kein Erfolg. TEST-Ergebnis, validierte Messdaten und Bestätigungen müssen zur aktuellen Konfigurationsrevision gehören; jede Speicherung der Konfiguration startet die Verifikation erneut. Für Messwertprüfung und Abschluss gilt weiterhin das Fünf-Minuten-Fenster der Diagnose. Das Dreiphasen-Simulatorprofil ist ausschließlich ein Software-/Workflow-Test.

Vor dem Webstart `pnpm db:migrate` mit erfolgreichem Baseline-Check ausführen. Die Migration `202610220001_modbus_commissioning_evidence` ergänzt Bestätigungszeitpunkte/Benutzer und repariert ausschließlich bereits abgeschlossene `TEST-EL-001`-Datensätze ohne technische Nachweise. Gültige Inbetriebnahmen bleiben gespeichert. In den hier geprüften lokalen Entwicklungs- und Acceptance-Datenbanken war dieser Zähler nicht vorhanden; ein externes Ziel wurde nicht verändert. Die lokale Entwicklungsdatenbank hatte eine abweichende Prüfsumme für `202609240008_dashboards`; ohne unterstützten Migrationspfad dort kein Upgrade erzwingen.

Zusätzliche Prüfungen: `pnpm exec vitest run tests/modbus-commissioning.test.ts`. Der PostgreSQL-Test läuft ausschließlich auf der isolierten Acceptance-Datenbank: nach deren Start und Migration `node scripts/acceptance-local.mjs test commissioning-db node_modules/vitest/vitest.mjs run --config vitest.commissioning.config.ts` (entspricht `pnpm test:commissioning:integration` mit der Acceptance-Umgebung). Er verwendet synthetische Daten und bereinigt seinen eigenen Testmandanten.

## Automatische SaaS-Preise

Unter Vertragsverwaltung kann SUPER_ADMIN zwischen Festpreis (`FIXED`) und Grundpreis plus abrechenbaren Messpunkten (`BASE_PLUS_METER`) wählen. Alle Beträge gelten für das ausgewählte Monats- oder Jahresintervall; es gibt keine automatische Umrechnung. Die Übersicht zeigt nach dem Speichern den serverseitig berechneten Gesamtpreis. `/billing` ist für TENANT_ADMIN ausschließlich lesbar und enthält keine externe Billing-ID. Energie- und Verbrauchstarife bleiben getrennt; diese Berechnung löst keine Rechnung oder Zahlung aus.

Die additive Migration `202610260001_saas_pricing` erhält bestehende Subscriptions als `FIXED`, einschließlich noch nicht festgelegter Preise. Meter werden standardmäßig abrechenbar; historische Altzähler aus `MeterReplacement` werden davon ausgenommen, auch innerhalb einer Wechselkette. Messwerte bleiben unverändert. Beim erfolgreichen Zählerwechsel wird der alte Zähler nicht abrechenbar und der neue abrechenbar, atomar mit Wechsel und Audit. `OFFLINE` und `MAINTENANCE` beeinflussen die Abrechenbarkeit nicht. Der aktuelle Bestand wird gezählt, ohne historische Stichtagsabrechnung oder zeitanteilige Berechnung.

Für lokale Entwicklung: Datenbank mit `pnpm db:local` starten, Migrationen nach dem Baseline-Check mit `pnpm db:migrate` anwenden und `pnpm db:generate` ausführen. Tests: `pnpm test:licensing` (nur lokale Demo-Datenbank mit `SEED_DEMO=true`) und `pnpm exec vitest run tests/saas-pricing.test.ts tests/billing-provider.test.ts`. Die neuen Integrationstests erzeugen und entfernen eigene Preis-/Zählerfixtures und prüfen die Migration in einem zurückgerollten Testschema.

## Independent WAL Watchdog

Der nächste operative Schritt ist als [Non-Production-Abnahmepaket](docs/operations-acceptance/README.md) vorbereitet: externe Notification-/On-call-Architektur, Drillverfahren, RPO/RTO-Messpläne und explizite Freigaben. Der reale [Human-On-Call Run 4](docs/operations-acceptance/RUN-4-ACCEPTANCE.md) ist PASSED; IAM, reale Recovery und operative RPO/RTO bleiben offen; die geschlossene technische Phase-3-Abnahme bleibt unverändert.

Der isolierte Watchdog ist für einen Fünf-Minuten-Takt konfiguriert und sendet synthetische Meldungen an einen separaten Loopback-Empfänger. Zwei echte Schedule-Läufe und eine menschliche ACK im isolierten Drill sind belegt; eine verlässliche operative Taktung und Operational/SLA Alert Response bleiben unbewiesen. **PHASE 3 TECHNICAL ACCEPTANCE: CLOSED.** Verbindlicher Status, getestete SHAs und Grenzen stehen in der [finalen Abnahmematrix](docs/acceptance/PHASE-3-FINAL-ACCEPTANCE.md); Einrichtung und isolierte Tests im [Integrationsnachweis](docs/acceptance/INDEPENDENT-WATCHDOG-INTEGRATION.md).

Aktuelle [Phase-3-Gesamtbewertung mit externen Restpunkten](docs/operations-acceptance/ASSESSMENT.md) und [Evidence Index](docs/operations-acceptance/EVIDENCE-INDEX.md): technische Abnahme CLOSED, Vorbereitung READY, operative Abnahme PENDING EXTERNAL VALIDATION.

Der lokal validierte [E-Mail-Drill-Kanal](docs/operations-acceptance/email-human-drill-channel.md) unterstuetzt Datei-Mail-Capture sowie einen ausschliesslich lokal getesteten SMTP-Transport. `pnpm drill:oncall:email:preflight` prueft nur Konfiguration ohne Verbindung. `pnpm drill:oncall:email:diagnose` prueft nach explizitem Auftrag SMTP-Verbindung und Authentifizierung (AUTO, angebotene LOGIN/PLAIN) mit `ONCALL_EMAIL_SEND=false`, ohne Nachricht. Konfiguration vorher ueber geschuetzte Environment-Injection bereitstellen; keine Secrets als CLI-Argumente. `ONCALL_SMTP_AUTH_METHOD` erlaubt AUTO (Default), LOGIN, PLAIN und CRAM-MD5. Externer Versand verlangt eine separate Live-Freigabe und alle Sicherheitsgates; der echte Human-On-Call-Drill bleibt ausstehend.

Der vorbereitete [Resend-Human-Drill-Provider](docs/operations-acceptance/resend-human-drill-channel.md) ergaenzt SMTP bei unveraendertem Standard DRY_RUN. `pnpm drill:oncall:email:resend:preflight` prueft nur Konfiguration ohne Request; `pnpm drill:resend:validate` testet mit Netzwerk-Guard und lokalen Fakes. `ONCALL_EMAIL_SEND=false` bleibt die sichere Vorgabe. Lokale Validierung ersetzt keinen echten Human-On-Call-Drill und keine spaetere Versandfreigabe.

Der aktuelle Drill-Absender ist `alerts@alerts.meterwerk.store`; Primary und Backup bleiben unveraendert. Das allgemeine historische Fenster vom 16.11.2026 ist abgelaufen und erteilt keine aktuelle Versandfreigabe. Ein spaeterer Live-Lauf braucht einen neu genehmigten versionierten Plan und eine passende persistierte Freigabe.

Ein einzelner [Resend-Drill am 23.11.2026](docs/operations-acceptance/RESEND-DRILL-20261123.md) ist separat vorbereitet (10:00 bis 10:30 Europe/Berlin), nicht ausgefuehrt. Der Send-Schalter bleibt `false`; der Runner unterstuetzt jetzt bestaetigtes Backup-ACK nach nachgewiesener Eskalation als zweiten Resolve-Pfad.

Beim On-Call-Operator bleibt ein abgewiesener verspaeteter Primary ACK jetzt
korrigierbar: `HUMAN_ACK_LATE`, weiterhin `HUMAN_ACK / ACTIVE`, kein gueltiger ACK
und kein finales FAIL. Nach Fristablauf kann der Operator bei erfuellten Gates
eskalieren. Der reale fehlgeschlagene Run vom 23.11.2026 bleibt unveraendert
`ABORTED / FAIL`. Details und Grenzen stehen im
[operational finding](docs/operations-acceptance/resend-human-drill-channel.md).

Der [neue Resend-Run ohne Live-Freigabe](docs/operations-acceptance/RESEND-RETRY-PREPARATION.md)
liegt getrennt unter `.local/oncall-drill/`. Status und Resume sind moeglich;
Ausfuehrung und Versand bleiben gesperrt. Die 21 alten realen Evidence-Dateien
bleiben unveraendert und werden gemaess Evidence-Policy nicht neu committed;
ein bereinigtes Hash-Verzeichnis und der operative Befund sind versioniert.

Run 4 des Resend-Human-On-Call-Drills (24.11.2026, 09:30?10:30 Europe/Berlin): [Vorbereitung, lokale Startschritte und Grenzen](docs/operations-acceptance/run4-preparation/README.md). Versand bleibt deaktiviert.

Reale Staging-Recovery-Vorbereitung: [Execution Package](docs/operations-acceptance/RECOVERY-EXECUTION-PACKAGE.md), v2-Preflight und leerer Run-State. Preparation READY; Execution BLOCKED; keine reale RPO-/RTO-Messung.
