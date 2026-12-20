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

Starte im separaten Backend-Projekt über VS Code **Run and Debug** die Konfigurationen **Roomies DEMO (8080)** und **Roomies REAL (8081)**. DEMO verwendet die Datenbank `Roomies`, REAL verwendet `RoomiesReal`. Die PowerShell-Alternative steht im Backend unter `doc/guides/demo-real-environments.md`.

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

## Docker

Das Dockerfile baut das Frontend mit Node.js 24 und startet den SvelteKit-Produktionsserver als Benutzer `node`. Im Container lauscht der Server auf `0.0.0.0:3000`.

### Lokaler Smoke-Test

```powershell
docker build -t roomies-frontend:local .
docker run --rm -d --name roomies-frontend -p 127.0.0.1:3000:3000 roomies-frontend:local
curl.exe --retry 5 --retry-connrefused -i http://localhost:3000/
curl.exe -i http://localhost:3000/robots.txt
curl.exe -i http://localhost:3000/chores
docker logs roomies-frontend
docker stop roomies-frontend
```

Die Startseite und `robots.txt` liefern HTTP 200. `/chores` leitet ohne Anmeldung mit HTTP 303 zur Startseite weiter. HTTP auf localhost genügt für diese Prüfung. Für den vollständigen Auth0-Login ist ein HTTPS-Origin erforderlich.

### REAL und DEMO verbinden

Lege `.env.docker` anhand von `.env.example` an. Für den vollständigen Betrieb braucht der Container `API_BASE_URL_REAL`, `API_BASE_URL_DEMO`, `DEMO_PASSWORD_HASH`, `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID`, `AUTH0_CLIENT_SECRET`, `AUTH0_AUDIENCE`, `AUTH0_REDIRECT_URI`, `AUTH0_POST_LOGOUT_REDIRECT_URI` und `AUTH_SESSION_SECRET`. Docker übergibt die Werte beim Start. SvelteKit liest sie serverseitig über `$app/env/private`. `.dockerignore` schliesst die Datei mit den Zugangsdaten vom Build-Kontext aus.

Setze für ein gemeinsames Docker-Netz beispielsweise `API_BASE_URL_REAL=http://roomies-real:8080` und `API_BASE_URL_DEMO=http://roomies-demo:8080`. Die Hostnamen müssen den tatsächlichen Containernamen oder Netzwerk-Aliasen entsprechen. `localhost` bezeichnet im Frontend-Container das Frontend selbst. Der SvelteKit-Server wählt anhand der authentifizierten Sitzung das passende Backend aus.

```powershell
docker network create roomies
docker network connect roomies roomies-real
docker network connect roomies roomies-demo
docker run --rm -d --name roomies-frontend --network roomies --env-file .env.docker -p 127.0.0.1:3000:3000 roomies-frontend:local
docker exec roomies-frontend node -e "Promise.all(['roomies-real','roomies-demo'].map(host => require('node:dns').promises.lookup(host))).then(console.log).catch(error => { console.error(error.message); process.exitCode = 1; })"
```

### Öffentlicher HTTPS-Origin

Der installierte Node-Adapter 6.0.0 ermittelt den Origin aus dem `Host`-Header und erwartet standardmässig HTTPS. Gib den öffentlichen Host am TLS-Eingang an den Container weiter und begrenze das Routing auf die vorgesehenen Hosts. Setze `HOST_HEADER`, `PROTOCOL_HEADER` oder `PORT_HEADER` nur, wenn ein vertrauenswürdiger Proxy die darin benannten Header kontrolliert. [SvelteKit Node-Adapter](https://svelte.dev/docs/kit/adapter-node#Environment-variables-PROTOCOL_HEADER-HOST_HEADER-and-PORT_HEADER)

Setze `AUTH0_REDIRECT_URI` auf die öffentliche HTTPS-URL mit `/auth/callback` und `AUTH0_POST_LOGOUT_REDIRECT_URI` auf die Logout-URL desselben Origins. Trage Callback-URL, Logout-URL und öffentlichen Web-Origin auch in Auth0 ein. Verwende denselben Sitzungsschlüssel für alle Instanzen desselben Deployments.

Für Azure App Service stellst du dasselbe Image über eine erreichbare Registry bereit. Hinterlege die Laufzeitwerte in den App-Einstellungen, setze die vom Frontend erreichbaren Backend-URLs ein und konfiguriere Port 3000 als Anwendungsport. Beim klassischen Custom-Container-Setup setzt du dafür `WEBSITES_PORT=3000`. [Azure App Service für Custom Container](https://learn.microsoft.com/en-us/azure/app-service/configure-custom-container)

## Frontend auf Azure App Service bereitstellen

1. Öffne im Azure-Portal die Übersicht von `roomies-real-backend` und prüfe den verwendeten App Service Plan. Erstelle die Web App `roomies-frontend` in der vorhandenen Ressourcengruppe `roomies` und wähle **denselben Linux-App-Service-Plan** in **Austria East** mit Tarif **F1 (Free)**. Wähle **Publish: Container** und die klassische Container-Konfiguration. Falls das Portal ein Startimage verlangt, kannst du das Quickstart-Image wählen. Der Workflow setzt später das Roomies-Image.
2. Aktiviere für die Frontend-Web-App **HTTPS Only** und **SCM Basic Auth Publishing Credentials**. Setze `WEBSITE_WEBDEPLOY_USE_SCM=true` in den App-Einstellungen. Speichere die Einstellungen und lade das Veröffentlichungsprofil der **Frontend-Web-App** aus deren Übersicht herunter. [Azure-Deployment mit Veröffentlichungsprofil](https://learn.microsoft.com/en-us/azure/app-service/deploy-container-github-action)
3. Lege im Frontend-Repository unter **Settings → Secrets and variables → Actions** die Repository-Secrets `AZURE_WEBAPP_NAME` mit dem Wert `roomies-frontend` und `AZURE_WEBAPP_PUBLISH_PROFILE` mit dem vollständigen XML-Inhalt des heruntergeladenen Profils an.

### Azure-App-Einstellungen

Kopiere unter **Übersicht → Standarddomäne** die tatsächlichen Azure-Domains beider Web Apps. Verwende die daraus gebildeten HTTPS-URLs in der Tabelle. Der öffentliche Frontend-Origin besteht aus `https://` und der Frontend-Domain.

| App-Einstellung | Wert |
| --- | --- |
| `WEBSITES_PORT` | `3000` |
| `API_BASE_URL_REAL` | HTTPS-Basis-URL aus der Azure-Übersicht von `roomies-real-backend`, ohne `/api` |
| `AUTH0_DOMAIN` | Auth0-Tenant-Domain ohne `https://` |
| `AUTH0_CLIENT_ID`, `AUTH0_CLIENT_SECRET` | Werte der Auth0-Anwendung **Roomies Web App** |
| `AUTH0_AUDIENCE` | Audience der Roomies API, wie im REAL-Backend konfiguriert |
| `AUTH0_REDIRECT_URI` | Öffentlicher Frontend-Origin mit `/auth/callback` |
| `AUTH0_POST_LOGOUT_REDIRECT_URI` | Öffentlicher Frontend-Origin |
| `AUTH_SESSION_SECRET` | 32 zufällige Bytes als Base64url, siehe [Auth0 Universal Login](#auth0-universal-login) |

Der installierte Node-Adapter 6.0.0 verwendet den öffentlichen `Host`-Header von App Service und standardmässig HTTPS. `ORIGIN` aus der Unterrichtsvorlage ist bei dieser Adapter-Version wirkungslos. Der Origin in den Auth0-URLs muss mit dem Host übereinstimmen, den Azure der Anwendung weitergibt. `API_BASE_URL_DEMO` und `DEMO_PASSWORD_HASH` kannst du beim späteren DEMO-Deployment ergänzen. [SvelteKit Node-Adapter](https://svelte.dev/docs/kit/adapter-node#Environment-variables-PROTOCOL_HEADER-HOST_HEADER-and-PORT_HEADER)

Ergänze in Auth0 unter **Roomies Web App → Settings** die HTTPS-Callback-URL unter **Allowed Callback URLs**, den öffentlichen Origin unter **Allowed Logout URLs** und denselben Origin unter **Allowed Web Origins**. Behalte die vorhandenen localhost-Einträge für die Entwicklung.

### GHCR und manuelles Deployment

Der Workflow veröffentlicht mit dem automatischen `GITHUB_TOKEN` nach `ghcr.io/<owner>/<repository>:<commit-sha>`. Für ein privates GHCR-Paket braucht App Service eigene Lesezugangsdaten. Setze `DOCKER_REGISTRY_SERVER_URL=https://ghcr.io`, `DOCKER_REGISTRY_SERVER_USERNAME` auf den GitHub-Benutzernamen und `DOCKER_REGISTRY_SERVER_PASSWORD` auf einen PAT (classic) mit `read:packages` und Zugriff auf das Paket. Für öffentliche GHCR-Pakete genügt der anonyme Pull. [GitHub Container Registry](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry)

Sobald der Workflow im GitHub-Standardbranch liegt, öffne **Actions → Deploy Roomies Frontend to Azure App Service → Run workflow** und wähle den Branch. Prüfe im Workflow-Lauf den Build, den GHCR-Push und das Deployment desselben Tags. Öffne nach dem Start die öffentliche HTTPS-Adresse und teste Login, Logout sowie eine Aktion im REAL-Modus. [Manuelle Workflows auf GitHub](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)

Bei einem Image-Pull-Fehler prüfe in **Deployment Center → Logs** zuerst GHCR-Berechtigungen und Tag. Bei Startproblemen sieh im Azure-**Log stream** nach und prüfe `WEBSITES_PORT=3000`. Bei Login- oder Formularfehlern gleiche den öffentlichen Host mit den Auth0-URLs ab.

## Wetter und Haushaltstipps

Das Dashboard zeigt das aktuelle Wetter für die ausgewählte WG und einen Haushaltstipp für den Tag. Über **Weather** oder **Zur Wettervorhersage** öffnet sich `/weather` mit fünf Prognosetagen, Niederschlag, Wind und Haushaltstipps. Beide Ansichten zeigen Abrufzeit und Quellenangaben und fragen den SvelteKit-Proxy `/api/weather` separat von den Seitendaten ab. Dieser leitet die Anfrage mit der bestehenden Session an das gewählte REAL- oder DEMO-Backend weiter. Die Antwort verwendet `Cache-Control: private, no-store`. Das Backend löst `Household.place` über Open-Meteo auf und speichert Wetterdaten zeitlich begrenzt im Arbeitsspeicher.

Für lokal und Azure gelten weiterhin die bestehenden Backend-URLs. Die Open-Meteo-Einstellungen sind optional und gehören ins Backend. Wetterdaten stammen von [Open-Meteo](https://open-meteo.com/) und Ortsdaten von [GeoNames](https://www.geonames.org/), lizenziert unter [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Die Gratis-API ist für nichtkommerzielle Projekte vorgesehen.

### Im Browser prüfen

1. Melde dich in REAL an und öffne das Dashboard für eine WG mit Schweizer `place`. Prüfe, dass zuerst das Dashboard und danach die Wetterkarte mit Ort, Wetterlage, Temperatur und dem Haushaltstipp für den Tag sichtbar werden.
2. Öffne `/weather` über die Navigation und die Wetterkarte. Prüfe fünf Prognosetage, Beobachtungszeit, Abrufzeit, Quellenangaben und einen Tipp je Tag. Prozentwerte zeigen eine Wahrscheinlichkeit, mm eine Niederschlagsmenge. Fehlende Werte erscheinen als Strich und `0` erscheint mit Einheit.
3. Starte mit gedrosseltem Netzwerk einen Abruf und wechsle vor der Antwort zu einer WG mit anderem Ort. Die alte Karte soll verschwinden und der neue Ort bestehen bleiben, auch wenn der vorige Abruf später eintrifft. Prüfe die WG-Auswahl zusätzlich in DEMO und die Rückkehr ins Dashboard mit dem gewählten Demo-Mitglied.
4. Prüfe ein lokales Backend mit unerreichbarem Wetterdienst. Die Karte zeigt einen Wetterfehler und **Erneut versuchen**. Chores, Shopping, Finances und der Roomie Score müssen weiterhin verfügbar sein.
5. Prüfe beide Wetteransichten bei mobilem und breitem Fenster, im hellen und dunklen Modus sowie mit allen sechs Farbpaletten.

## Mit KI erstellen

Im Roomies Chat öffnet **Mit KI erstellen** eine Vorschau für eine Aufgabe, einen
Einkaufsartikel oder eine Ausgabe. Nach der Beschreibung kannst du alle Felder
bearbeiten und anschliessend **Bestätigen und erstellen** wählen. Bei Ausgaben
wählst du die Beteiligten und siehst die voraussichtliche Aufteilung in Rappen.
In REAL stammt der Ersteller aus deiner aktiven Mitgliedschaft. In DEMO kannst
du ihn aus der aktuellen WG auswählen.

Generierung und Bestätigung laufen über die bestehenden Auth0-Sitzungen im
Frontend. Bestätigungen gelten für 15 Minuten und sind an Sitzung, WG und
Entwurfstyp gebunden. Nach einem Neustart kannst du einen neuen Entwurf erzeugen.
