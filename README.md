# Roomies Frontend

Roomies hilft bei der Organisation einer WG. Dieses Repository enthält das Frontend mit Svelte 5, SvelteKit 3 und JavaScript. Bootstrap 5 liefert das responsive Layout. Axios ist für HTTP-Anfragen an das Spring-Boot-Backend eingerichtet, das in einem separaten Repository verwaltet wird.

## Einrichtung

Für die lokale Entwicklung brauchst du Node.js ab 22.17 und npm. Installiere die Abhängigkeiten im Projektordner:

```sh
npm install
```

Falls noch keine `.env` existiert, kopiere `.env.example` nach `.env` und konfiguriere darin die Backend-Adresse über `API_BASE_URL`.

### Auth0 Universal Login

Ergänze in deiner `.env` die Werte aus `.env.example`. Verwende die Domain ohne `https://`, die Client ID und das Client Secret der Auth0-Anwendung **Roomies Web App**. Die Anwendung verwendet **Client Secret (Post)**. Die Audience ist `https://api.roomies.example`. Die lokalen URLs müssen mit den Auth0-Einstellungen übereinstimmen.

- Allowed Callback URL und `AUTH0_REDIRECT_URI` verwenden `http://localhost:5173/auth/callback`.
- Allowed Logout URL und `AUTH0_POST_LOGOUT_REDIRECT_URI` verwenden `http://localhost:5173`.
- Allowed Web Origin verwendet `http://localhost:5173`.

Erzeuge den separaten Sitzungsschlüssel für `AUTH_SESSION_SECRET`:

```sh
node -p "require('node:crypto').randomBytes(32).toString('base64url')"
```

Setze in einer Produktionseinrichtung die entsprechenden HTTPS-URLs und verwende auf allen Instanzen desselben Deployments denselben Sitzungsschlüssel. Ein Schlüsselwechsel meldet bestehende Sitzungen ab. Die Sitzung läuft spätestens nach acht Stunden oder beim früheren Ablauf eines Tokens ab und erfordert dann eine erneute Anmeldung.

## Entwicklung

```sh
npm run dev
```

Öffne `http://localhost:5173`. Die öffentliche Startseite und die Auth0-Anmeldung funktionieren ohne laufendes Spring-Boot-Backend. Für die Daten auf dem Dashboard und den Fachseiten muss das Backend unter `API_BASE_URL` erreichbar sein. Die bestehende Auswahl des Haushalts und des Mitglieds steht nach der Anmeldung weiterhin zur Verfügung.

SvelteKit sendet das Auth0-Access-Token aus der Sitzung bei allen serverseitigen API-Anfragen an das JWT-geschützte Spring-Boot-Backend. Bei einer abgelehnten Sitzung meldest du dich ab und erneut an. Die Zuordnung des Auth0-Kontos zu einem Roomies-Mitglied und dessen Haushalt folgt separat.

## Build und Authentifizierungstests

```sh
npm run build
npm run test:auth
```

Die Tests verwenden den Produktions-Build mit simuliertem Auth0 und Backend. Sie prüfen Login, Logout und die Token-Weitergabe für Seiten und Form Actions inklusive paralleler Sitzungen. Sie benötigen keine Zugangsdaten.
