# Externer Notification- und Human-On-call-Drill

[Paket](README.md) · [Gates](APPROVALS-AND-GATES.md) · [Evidence](EVIDENCE-SCHEMA.md)

Status: Verfahren und isolierter PagerDuty Events API v2 Probe-Adapter
vorbereitet; externer Probeversand **BLOCKED bis der Provider-Key sicher als
GitHub Repository Secret bereitsteht**. Ein vollständiger repräsentativer
Drill bleibt außerdem von Observer-/Service-/Rollenfreigaben abhängig. Kein Versandauftrag durch
dieses Dokument. Genau ein Incident: **STALE_PIPELINE**, ohne Production,
Kundendaten, Hardware, IONOS- oder Staging-Zugriff.

## Repräsentativität und Rollentrennung

Drill Lead injiziert/repariert nur den dedizierten Test-Heartbeat. Primary und
Backup sind reale benannte Bereitschaftspersonen mit ihrem üblichen genehmigten
Kommunikationskanal, Endgerät und realistischen Benachrichtigungseinstellungen.
Ein Beobachter protokolliert und überwacht Abbruch; ein unabhängiger Reviewer
prüft anschließend Evidence. Fehlende Rollentrennung wird vorab als Abweichung
genehmigt und begrenzt das Ergebnis. Kein vorformulierter automatischer ACK.

Der Operator kennt Zweck und freigegebenes Zeitfenster, aber idealerweise nicht
die genaue Injektionssekunde. Das ist nur mit vorheriger Zustimmung zulässig.
Ansonsten wird „angekündigter Zeitpunkt“ dokumentiert; kein unbeobachteter
24/7-On-call-Nachweis daraus. Anwesenheit, Belastung, Bereitschaftsmodell,
Geräte-/Netzzustand und Providerroute sind Teil der Evidence. Persönliche
Kontaktdaten bleiben im genehmigten Betreiberverzeichnis, außerhalb des Repos.

## Externe Notification-Prozedur

1. A1–A5, A8–A9 und G0–G2 prüfen. A6–A7 gelten erst für separate RPO/RTO-
   Drills und sind keine Voraussetzung für diesen reinen Heartbeat-/On-call-Test.
   Version/SHA des separaten Kandidaten, Environment,
   Source-ID, Incident-ID, Kanalreferenz, Primary/Backup, Zeitraum, Ziele und
   Abbruchkontakt einfrieren. Clock-Offsets und Evidence-Aufzeichnung prüfen.
   Kein Start, solange ein Gate fehlt.
2. Der dedizierte Non-Production-Heartbeat liefert zunächst regelmäßig frische
   Beobachtungen. Der unabhängig gestartete Observer bestätigt vorab healthy.
   Quelle und Observer müssen in getrennten Fehlerdomänen des Testprozesses
   laufen; bei Ausfall des Observers ist der Test ungültig, nicht bestanden.
3. Drill Lead stoppt ausschließlich diesen Heartbeat und erfasst
   `incidentInjectedAtUtc`. Keine Änderung am echten WAL-Uploader, existierenden
   Workflow, Staging oder IONOS. Letzten Heartbeat unverändert aufbewahren.
4. Der Observer läuft selbstständig weiter; kein synchroner Aufruf der
   Klassifikation durch die Injektion. Vorschlag: Pollintervall 60 s und
   Stale-Schwelle 900 s. Beide Werte sind für diesen separaten Drill zu
   genehmigen; der bestehende Watchdog-Cron bleibt unberührt. Bei strikt `age >
threshold` ist `firstObservableFailureAtUtc` die erste UTC-Millisekunde
   nach `lastHeartbeatAtUtc + threshold`. Diese abgeleitete Zeit bekommt eine
   Quellenreferenz und die Kennzeichnung `derived`, nicht `observed`.
5. Erster selbstständiger Poll mit STALE_PIPELINE erfasst `detectedAtUtc`,
   beobachtetes Alter, Source-Beleg und technischen FAILED-Zustand. Eine andere
   Klassifikation wird als Abweichung/Fehler geführt; kein passender Zustand
   wird nachträglich erfunden.
6. Der isolierte Adapter schreibt den Dispatch-Versuch vorab und sendet die
   allowlist-basierte STALE_PIPELINE-Payload an PagerDuty Events API v2.
   HTTP 202 wird nur als Providerannahme gewertet. Separat wird der echte
   PagerDuty-Incident-/Notification-Readback als Empfangsbeleg erfasst. Der Provider muss die
   Nachricht an den realen Operator-Kanal leiten. Receiverquittung nach
   vorab definiertem Empfangspunkt mit Message-ID, Incident-ID und UTC erfassen.
   HTTP 2xx oder ein lokaler JSONL-Eintrag allein erfüllt dieses Gate nicht.
   Die vorbereitete manuelle Probe ist kein vollständiger Drill. Secret-Name:
   `PAGERDUTY_ROUTING_KEY`; nicht im Repository oder in Prozessargumenten ablegen.

## Menschliche On-call-Prozedur und Abschluss

7. Operator Florian1518 (oder ein vorab genehmigter realer Vertreter) erfasst
   den Zeitpunkt, an dem er die Nachricht tatsächlich sieht:
   `operatorSeenAtUtc`. Wenn der Kanal kein verlässliches Read-Ereignis liefert,
   zeitnahe authentifizierte Selbstauskunft mit Beobachterreferenz verwenden;
   Messunsicherheit markieren. Nie aus Dispatch, Receipt oder ACK rückrechnen.
8. Operator bestätigt selbst, mit identifizierbarer Person und Incident-ID:
   `humanAcknowledgedAtUtc`. Ein reines Provider-Servicekonto oder der Drill-
   Injector als automatisch eingesetzter Actor genügt nicht. Direkt danach
   technischen FAILED-Zustand erneut sichern; ACK muss Health unverändert lassen.
9. Operator führt Diagnose durch und dokumentiert `diagnosticActionAtUtc`:
   Environment/Incident prüfen, Runbook öffnen, Alter des letzten Heartbeats,
   Observer-Funktion und Providerroute prüfen; Arbeitshypothese „Test-Heartbeat
   gestoppt“ samt Beleg festhalten. Kein Staging-, IAM- oder Kundenzugriff.
10. Nach Diagnose beginnt die genehmigte Reparatur (`recoveryActionStartedAtUtc`):
    den dedizierten Test-Heartbeat wieder starten. Wer ausführt und wer anweist,
    bleibt nachvollziehbar. Kein Editieren des Health-Flags, keine nachträglich
    angepassten Zeitstempel, kein Überschreiben des alten Fehlers.
11. Der Observer bestätigt zwei aufeinanderfolgende frische erfolgreiche Polls.
    `healthyAgainAtUtc` ist der zweite bestätigende Poll; beide Beobachtungen
    bleiben erhalten. Das ist Health dieses Test-Heartbeats, kein vollständiger
    Meterwerk-Service-RTO. Erst jetzt ist Provider-Resolve erlaubt.
12. Lead und Reviewer kontrollieren Korrelation, sichere Payload, Zustellbeleg,
    menschliche ACK, Diagnose, technische Reparatur und Metriken. Auditabschluss
    mit `incidentClosedAtUtc`, Prüfer, Ergebnis je Gate und Findings. Alle
    Alerts/Attempts/Receipts bleiben erhalten, auch wenn das Ergebnis FAILED,
    ABORTED oder INCONCLUSIVE lautet. Kontrollierte Testprozesse beenden;
    Evidence nach genehmigter Retention sichern, keine fremden Daten löschen.

## Pflichtzeitpunkte und Metriken

Alle zehn vom Auftrag geforderten Zeitpunkte sind getrennte UTC-Felder:
Injection, first observable failure, Detection, Dispatch, External Receipt,
Operator Seen, Human ACK, Recovery Start, Healthy Again, Incident Closed.
Zusätzlich: Provider-Annahme, Diagnose, Incident Declaration und jedes Retry-
Attempt. Quelle, Erfassungszeit und Zeitunsicherheit gehören zu jedem Ereignis.

| Metrik                                   | Formel, jeweils Endzeit minus Startzeit   |
| ---------------------------------------- | ----------------------------------------- |
| Incident → detection                     | detected − incidentInjected               |
| Detection → delivery                     | externalReceived − detected               |
| Delivery → human acknowledgement         | humanAcknowledged − externalReceived      |
| Incident → acknowledgement               | humanAcknowledged − incidentInjected      |
| Acknowledgement → recovery start         | recoveryActionStarted − humanAcknowledged |
| Recovery start → healthy                 | healthyAgain − recoveryActionStarted      |
| Incident → healthy                       | healthyAgain − incidentInjected           |
| Ergänzend: sichtbarer Fehler → detection | detected − firstObservableFailure         |
| Ergänzend: Receipt → Seen                | operatorSeen − externalReceived           |

Integer-Millisekunden speichern, Sekunden nur zur Darstellung. Negative oder
widersprüchliche Intervalle sind `CLOCK_OR_ORDER_INVALID`, kein Nullwert.
Verspätete Callbacks können nach ACK eingehen: Provider-Ereigniszeit und lokale
Erfassungszeit bleiben deshalb getrennt. Unbelegte Ereigniszeiten bleiben
unbekannt; bei zu hoher Unsicherheit wird kein Timing-Gate als PASSED gewertet.

## Abbruch und Eskalation

Sofort stoppen bei falschem Environment/Empfänger, sensibler Payload, Verlust
der Auditierung, nicht genehmigter Aktion, realem Betriebsincident oder
ausbleibendem unabhängigen Observer. Keine automatische Eskalation an nicht
genehmigte Personen. Bei überschrittenem Receipt-/ACK-Ziel erst dokumentierter
Testfehler, danach nur genehmigten Backup/Abbruchkontakt nutzen. Fensterende
beendet neue Sendeversuche; der Lead stellt ausschließlich den Test-Heartbeat
wieder her. Ein Abbruch erzeugt keine operative PASS-Evidence. Wiederholung
benötigt neue Run-ID und Fensterbestätigung; fehlgeschlagener Run bleibt erhalten.
