# Müllkarte

Eigene Lovelace-Karte für den Abfall-Kalender in Home Assistant.

![Müllkarte Vorschau](images/preview.png)

- Vorne: nächste Abholung in einer Zeile (56 px hoch, wie die alte Trash-Card).
  Stehen an einem Tag zwei Abholungen an, teilt ein diagonaler Schnitt die Zeile in beide Farben.
- Klick auf die Karte: eigenes Popup mit den nächsten 7 Terminen.
- Farben und Icons je Abfallart: Gelber Sack gelb, Papier blau,
  Graue Tonne grau, Bio grün, Christbaum grün, sonst lila.

## Installation über HACS

Als Custom Repository (Kategorie: Dashboard) hinzufügen und installieren.
Danach die Ressource `/hacsfiles/ha-muellkarte/muellkarte.js` als
JavaScript-Modul eintragen, falls HACS das nicht selbst tut.

## Konfiguration

```yaml
type: custom:muellkarte-card
entity: calendar.abfall # eigene Kalender-Entität eintragen
count: 7
grid_options:
  columns: 6
  rows: 1
```

| Option | Standard | Bedeutung |
|---|---|---|
| `entity` | – | Kalender-Entität mit den Abholterminen |
| `count` | 7 | Termine im Popup |
| `days` | 180 | Suchzeitraum in Tagen |
| `drop_today_after` | `11:00` | Heutige Abholung danach ausblenden |
