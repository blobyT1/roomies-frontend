# Roomies Frontend

Roomies hilft bei der Organisation einer WG. Dieses Repository enthält das Frontend mit Svelte 5, SvelteKit 3 und JavaScript. Bootstrap 5 liefert das responsive Layout. Axios ist für HTTP-Anfragen an das Spring-Boot-Backend eingerichtet, das in einem separaten Repository verwaltet wird.

## Einrichtung

Für die lokale Entwicklung brauchst du Node.js ab 22.17 und npm. Installiere die Abhängigkeiten im Projektordner:

```sh
npm install
```

Falls noch keine `.env` existiert, kopiere `.env.example` nach `.env`. Ergänze in deiner bestehenden Frontend-`.env` die getrennten Backend-Adressen:

```dotenv
API_BASE_URL_DEMO=http://localhost:8080
API_BASE_URL_REAL=http://localhost:8081
```

Der frühere Eintrag `API_BASE_URL` wird durch diese zwei Werte ersetzt.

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

### Demo-Passwort

Erzeuge den Passwort-Hash im interaktiven Terminal aus dem Frontend-Projektordner:

```powershell
node scripts/hash-demo-password.js
```

Gib dein persönliches Demo-Passwort ein. Die Eingabe bleibt unsichtbar. Übernimm die ausgegebene Zeile `DEMO_PASSWORD_HASH=…` in die Frontend-`.env`. Nach Änderungen an `.env` startest du den Dev-Server neu.

Nach der Passwortprüfung startet SvelteKit den bestehenden Auth0-Login. Die Demo-Freigabe steckt im zehn Minuten gültigen, verschlüsselten Transaktionscookie. Nach Auth0-Login speichert das verschlüsselte Sitzungscookie die gewählte Umgebung. Das Demo-Backend prüft weiterhin, ob die Auth0-User-ID `ROOMIES_DEMO_SUB` entspricht.

Pro Client-IP und Frontend-Prozess sind fünf Passwortversuche in 15 Minuten möglich. Der Zähler wird bei Erfolg zurückgesetzt. Bei mehreren Frontend-Instanzen gilt das Limit je Prozess. Hinter einem Proxy kann `getClientAddress()` die Proxy-IP liefern, sodass Clients einen Zähler teilen. [SvelteKit zur Client-IP hinter Proxys](https://svelte.dev/docs/kit/adapter-node#Environment-variables-ADDRESS_HEADER-and-XFF_DEPTH)

## Entwicklung

```sh
npm run dev
```

Starte im separaten Backend-Projekt über VS Code **Run and Debug** die Konfigurationen **Roomies DEMO (8080)** und **Roomies REAL (8081)**. DEMO verwendet die Datenbank `Roomies`, REAL verwendet `RoomiesReal`. Die PowerShell-Alternative steht im Backend unter `doc/demo-real-environments.md`.

Öffne `http://localhost:5173`. Wähle **Roomies → Login** oder **Sign Up** für REAL und **Roomies Demo → Test Login** für DEMO. Nach der Anmeldung zeigt die Navbar die aktive Umgebung. Zum Wechseln meldest du dich ab und wählst erneut. Vor der Umstellung ausgestellte Sitzungen erfordern eine erneute Anmeldung.

SvelteKit sendet das Auth0-Access-Token der Sitzung bei allen API-Aufrufen an das Backend der gewählten Umgebung. In DEMO bleiben die manuellen WG- und Mitgliedsselektoren verfügbar.

### Onboarding und WG-Verwaltung in REAL

Nach der Anmeldung führt Roomies Konten ohne aktive WG-Mitgliedschaft zum Onboarding. Dort kannst du eine WG gründen oder mit einem Join Code beitreten. Name und E-Mail werden aus dem Auth0-Profil vorbelegt und können geändert werden. Nach der Gründung zeigt die Bestätigung den ersten Join Code und sein Ablaufdatum. Kopiere ihn, bevor du zur WG weitergehst.

Roomies prüft die aktive Mitgliedschaft und Rolle serverseitig bei jedem Zugriff. Eine einzelne WG wird automatisch gewählt. Bei mehreren Mitgliedschaften kannst du in der Navbar wechseln. Die Auswahl bleibt über `householdId` in der Navigation erhalten und wird zusätzlich als geprüfte Browserpräferenz gespeichert.

Unter **Household** können ADMINs neue Join Codes erzeugen und kopieren. Der vorherige Code wird dabei ungültig. Unter **Members** können ADMINs aktive MEMBER der aktuellen WG nach Bestätigung deaktivieren. Die Historie und offene Ausgabenanteile bleiben sichtbar. **Create or join another household** führt zurück zum Onboarding.

## Build und Authentifizierungstests

```sh
npm run build
npm run test:auth
```

Die Tests verwenden den Produktions-Build mit simuliertem Auth0 und zwei simulierten Backends. Sie prüfen die Umgebungstrennung, die WG-Mitgliedschaft und die Rollenprüfungen für Onboarding und Verwaltung. Sie benötigen keine Zugangsdaten.
