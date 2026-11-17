# Roomies Frontend

Roomies hilft bei der Organisation einer WG. Dieses Repository enthält das Frontend mit Svelte 5, SvelteKit 3 und JavaScript. Bootstrap 5 liefert das responsive Layout. Axios ist für HTTP-Anfragen an das Spring-Boot-Backend eingerichtet, das in einem separaten Repository verwaltet wird.

## Einrichtung

Für die lokale Entwicklung brauchst du Node.js ab 22.17 und npm. Installiere die Abhängigkeiten im Projektordner:

```sh
npm install
```

Falls noch keine `.env` existiert, kopiere `.env.example` nach `.env` und konfiguriere darin die Backend-Adresse über `API_BASE_URL`.

## Entwicklung

```sh
npm run dev
```

Öffne die im Terminal angezeigte Adresse, normalerweise `http://localhost:5173`. Das Dashboard und die Roomies-Platzhalterseiten funktionieren ohne laufendes Backend. Für die Einkaufsliste unter `/shopping` muss das Roomies-Backend an der in `.env` konfigurierten Adresse laufen. Wähle auf der Seite einen Haushalt aus, um seine Einkaufsliste zu sehen, Einträge hinzuzufügen und sie als gekauft zu markieren.

Den Produktions-Build kannst du mit `npm run build` prüfen.
