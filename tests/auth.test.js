import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { runInNewContext } from "node:vm";
import { EncryptJWT, exportJWK, generateKeyPair, jwtDecrypt, SignJWT } from "jose";
import { calculatePKCECodeChallenge } from "openid-client";
import { createDemoPasswordHash } from "#lib/server/demo-password.js";
import { createMockRoomiesApi } from "./mock-roomies-api.js";

const origin = "https://roomies.test";
const issuer = "https://auth0.roomies.test/";
const clientId = "test-client";
const clientSecret = "test-client-secret";
const apiToken = "test-api-token";
const secondApiToken = "other-test-api-token";
const audience = "https://api.roomies.test";
const demoPassword = "test-only demo password ä!";
const pendingCodes = new Map();
let discoveryAvailable = true;
const backend = createMockRoomiesApi([apiToken, secondApiToken]);
const demoBackend = createMockRoomiesApi([apiToken, secondApiToken]);
let tokenRequests = 0;
const servers = [];
const fetchHttp = globalThis.fetch;
let appUrl;

async function listen(handler) {
  const server = createServer(handler).listen(0, "127.0.0.1");
  servers.push(server);
  await once(server, "listening");
  return `http://127.0.0.1:${server.address().port}`;
}

before(async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256", { extractable: true });
  const jwk = { ...await exportJWK(publicKey), alg: "RS256", kid: "test-key" };
  const realUrl = await listen(backend.handle);
  const demoUrl = await listen(demoBackend.handle);

  Object.assign(process.env, {
    API_BASE_URL_REAL: realUrl,
    API_BASE_URL_DEMO: demoUrl,
    DEMO_PASSWORD_HASH: await createDemoPasswordHash(demoPassword),
    AUTH0_DOMAIN: new URL(issuer).hostname,
    AUTH0_CLIENT_ID: clientId,
    AUTH0_CLIENT_SECRET: clientSecret,
    AUTH0_AUDIENCE: audience,
    AUTH0_REDIRECT_URI: `${origin}/auth/callback`,
    AUTH0_POST_LOGOUT_REDIRECT_URI: origin,
    AUTH_SESSION_SECRET: randomBytes(32).toString("base64url"),
  });

  globalThis.fetch = async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin !== new URL(issuer).origin) return fetchHttp(input, options);

    if (url.pathname === "/.well-known/openid-configuration") {
      if (!discoveryAvailable) return new Response(null, { status: 503 });
      return Response.json({
        issuer,
        authorization_endpoint: `${issuer}authorize`,
        token_endpoint: `${issuer}oauth/token`,
        end_session_endpoint: `${issuer}oidc/logout`,
        jwks_uri: `${issuer}jwks`,
        code_challenge_methods_supported: ["S256"],
        id_token_signing_alg_values_supported: ["RS256"],
        token_endpoint_auth_methods_supported: ["client_secret_post"],
      });
    }
    if (url.pathname === "/jwks") return Response.json({ keys: [jwk] });
    assert.equal(url.pathname, "/oauth/token");
    tokenRequests++;
    const params = new URLSearchParams(await new Request(input, options).text());
    const code = params.get("code");
    const grant = pendingCodes.get(code);
    pendingCodes.delete(code);
    if (!grant) return Response.json({ error: "invalid_grant" }, { status: 400 });

    assert.equal(params.get("grant_type"), "authorization_code");
    assert.equal(params.get("client_id"), clientId);
    assert.equal(params.get("client_secret"), clientSecret);
    assert.equal(params.get("redirect_uri"), `${origin}/auth/callback`);
    assert.equal(await calculatePKCECodeChallenge(params.get("code_verifier")), grant.challenge);
    const idToken = await new SignJWT({ name: "Test Roomie", email: "roomie@example.test", sid: "test-sid", nonce: grant.nonce })
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .setSubject(grant.subject).setIssuer(issuer).setAudience(clientId)
      .setIssuedAt().setExpirationTime("1h").sign(privateKey);
    return Response.json({ access_token: grant.accessToken, token_type: "Bearer", expires_in: grant.expiresIn, id_token: idToken });
  };

  // Exercise the production adapter behind a simulated HTTPS reverse proxy.
  const { handler } = await import("../build/handler.js");
  appUrl = await listen((request, response) => {
    request.headers.host = new URL(origin).host;
    handler(request, response, () => response.writeHead(404).end());
  });
});

after(async () => {
  globalThis.fetch = fetchHttp;
  await Promise.all(servers.map((server) => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  })));
});

function client() {
  const cookies = new Map();
  return {
    cookies,
    async request(path, options = {}) {
      const headers = new Headers(options.headers);
      headers.set("cookie", Array.from(cookies, ([key, value]) => `${key}=${value}`).join("; "));
      const response = await fetchHttp(`${appUrl}${path}`, { ...options, headers, redirect: "manual" });
      for (const entry of response.headers.getSetCookie()) {
        const [pair] = entry.split(";");
        const separator = pair.indexOf("=");
        const name = pair.slice(0, separator);
        const value = pair.slice(separator + 1);
        if (value) cookies.set(name, value);
        else cookies.delete(name);
      }
      return response;
    },
  };
}

function redirectLocation(response) {
  assert.equal(response.status, 303);
  return response.headers.get("location");
}

function authorizationParams(response) {
  const url = new URL(redirectLocation(response));
  assert.equal(url.href.split("?")[0], `${issuer}authorize`);
  assert.ok(response.headers.getSetCookie().some((cookie) =>
    /^__Host-roomies-transaction=.*; Path=\/;.*HttpOnly; Secure; SameSite=Lax/i.test(cookie)));
  return url.searchParams;
}

async function start(browser, path = "/login") {
  return authorizationParams(await browser.request(path));
}

function unlock(browser, password, requestOrigin = origin) {
  return browser.request("/demo/unlock", {
    method: "POST", headers: { origin: requestOrigin, accept: "text/html" }, body: new URLSearchParams({ password }),
  });
}

function decryptCookie(browser, kind) {
  return jwtDecrypt(browser.cookies.get(`__Host-roomies-${kind}`), Buffer.from(process.env.AUTH_SESSION_SECRET, "base64url"));
}

function prepareCode(params, {
  nonce = params.get("nonce"), expiresIn = 300, accessToken = apiToken, subject = "auth0|test-subject",
} = {}) {
  const code = randomBytes(16).toString("hex");
  pendingCodes.set(code, { challenge: params.get("code_challenge"), nonce, expiresIn, accessToken, subject });
  return `/auth/callback?${new URLSearchParams({ state: params.get("state"), code })}`;
}

async function signedInBrowser(options) {
  const browser = client();
  assert.equal(redirectLocation(await browser.request(prepareCode(await start(browser), options))), "/");
  return browser;
}

function submit(browser, path, fields) {
  return browser.request(path, {
    method: "POST", headers: { origin, accept: "application/json", "x-sveltekit-action": "true" },
    body: new URLSearchParams(fields),
  });
}

function assertApiRequests(start, token, endpoints, api = backend) {
  const requests = api.requests.slice(start);
  assert.deepEqual(requests.map(({ method, path }) => `${method} ${path}`).sort(), [...endpoints].sort());
  for (const request of requests) assert.equal(request.authorization, `Bearer ${token}`);
  return requests;
}

test("anonymous entry is public, protected pages and actions are guarded", async () => {
  const browser = client();
  const startCount = backend.requests.length;
  const demoStartCount = demoBackend.requests.length;
  const page = await browser.request("/?householdId=hidden");
  const html = await page.text();
  assert.match(html, /Welcome to Roomies!/);
  assert.match(html, /For real shared flats/);
  assert.match(html, /For development and testing/);
  assert.match(html, /href="\/login"/);
  assert.match(html, /href="\/signup"/);
  assert.match(html, /href="\/demo\/unlock"[^>]*>Test Login/);
  assert.match(html, /roomies-theme-mode/);
  assert.doesNotMatch(html, /href="\/chores"/);
  assert.match(page.headers.get("cache-control"), /no-store/);
  for (const path of ["/chores", "/shopping", "/finances", "/members", "/household"]) {
    assert.equal(redirectLocation(await browser.request(path)), "/");
  }
  assert.deepEqual(await (await browser.request("/chores/__data.json")).json(), { type: "redirect", status: 303, location: "/" });
  const action = await browser.request("/household?/createHousehold", {
    method: "POST", headers: { origin, accept: "application/json", "x-sveltekit-action": "true" },
    body: new URLSearchParams({ name: "Blocked" }),
  });
  assert.deepEqual(await action.json(), { type: "redirect", status: 303, location: "/" });
  assert.equal(backend.requests.length, startCount);
  assert.equal(demoBackend.requests.length, demoStartCount);
});

test("login and signup initiate PKCE and discovery recovers after an outage", async () => {
  const browser = client();
  discoveryAvailable = false;
  try {
    assert.equal(redirectLocation(await browser.request("/login")), "/?auth=unavailable");
  } finally {
    discoveryAvailable = true;
  }
  const login = await start(browser);
  assert.equal((await decryptCookie(browser, "transaction")).payload.environment, "REAL");
  const signup = await start(browser, "/signup");
  assert.equal((await decryptCookie(browser, "transaction")).payload.environment, "REAL");
  assert.equal(login.get("response_type"), "code");
  assert.equal(login.get("audience"), audience);
  assert.equal(login.get("code_challenge_method"), "S256");
  assert.equal(login.get("redirect_uri"), `${origin}/auth/callback`);
  assert.equal(signup.get("screen_hint"), "signup");
  assert.ok(login.get("state") && login.get("nonce") && login.get("code_challenge"));
  assert.notEqual(login.get("state"), signup.get("state"));
});

test("callback consumes the transaction and handles invalid or cancelled responses", async () => {
  const browser = client();
  assert.equal(redirectLocation(await browser.request("/auth/callback?code=invalid")), "/?auth=invalid-callback");
  const beforeRequests = tokenRequests;
  let params = await start(browser);
  assert.equal(redirectLocation(await browser.request("/auth/callback?state=wrong&code=invalid")), "/?auth=invalid-callback");
  assert.equal(redirectLocation(await browser.request(`/auth/callback?state=${params.get("state")}&code=invalid`)), "/?auth=invalid-callback");

  for (const [query, reason] of [["error=access_denied", "cancelled"], ["error=server_error", "unavailable"], ["", "missing-code"]]) {
    params = await start(browser);
    const path = `/auth/callback?state=${params.get("state")}&${query}`;
    assert.equal(redirectLocation(await browser.request(path)), `/?auth=${reason}`);
  }
  assert.equal(tokenRequests, beforeRequests);

  params = await start(browser);
  assert.equal(redirectLocation(await browser.request(`/auth/callback?state=${params.get("state")}&code=invalid`)), "/?auth=exchange-failed");
  params = await start(browser);
  assert.equal(redirectLocation(await browser.request(prepareCode(params, { nonce: "wrong-nonce" }))), "/?auth=exchange-failed");
  assert.equal(browser.cookies.has("__Host-roomies-session"), false);
});

test("login persists an encrypted session, protects logout and keeps tokens out of load data", async () => {
  const browser = client();
  const response = await browser.request(prepareCode(await start(browser)));
  assert.equal(redirectLocation(response), "/");
  const cookie = response.headers.getSetCookie().find((entry) => entry.startsWith("__Host-roomies-session="));
  assert.match(cookie, /Path=\/;.*HttpOnly; Secure; SameSite=Lax/i);
  assert.doesNotMatch(cookie, /test-api-token|Test Roomie/);
  const { payload } = await jwtDecrypt(browser.cookies.get("__Host-roomies-session"), Buffer.from(process.env.AUTH_SESSION_SECRET, "base64url"));
  assert.equal(payload.accessToken, apiToken);
  assert.equal(payload.environment, "REAL");
  assert.equal(browser.cookies.has("__Host-roomies-transaction"), false);

  const home = await (await browser.request("/")).text();
  assert.match(home, /Test Roomie/);
  assert.match(home, /Roomies Dashboard/);
  assert.match(home, /Active environment:<\/span>\s*Roomies\s*<\/span>/);
  assert.doesNotMatch(home, /test-api-token|test-client-secret|auth0\|test-subject/);
  const layoutData = await (await browser.request("/__data.json")).text();
  assert.match(layoutData, /Test Roomie/);
  assert.doesNotMatch(layoutData, /test-api-token|test-client-secret|auth0\|test-subject/);
  for (const path of ["/chores", "/shopping", "/finances", "/members", "/household"]) {
    assert.equal((await browser.request(path)).status, 200);
  }
  const mutation = await browser.request("/household?/createHousehold", {
    method: "POST", headers: { origin, accept: "application/json", "x-sveltekit-action": "true" },
    body: new URLSearchParams({ name: "Test WG", address: "Wiesenweg 1", place: "Winterthur" }),
  });
  assert.match(await mutation.text(), /"type":"success".*test-household/);

  assert.equal((await browser.request("/logout")).status, 405);
  assert.equal((await browser.request("/logout", {
    method: "POST", headers: { origin: "https://other.test", "content-type": "application/json" }, body: "{}",
  })).status, 403);
  assert.ok(browser.cookies.has("__Host-roomies-session"));

  const logout = new URL(redirectLocation(await browser.request("/logout", { method: "POST", headers: { origin } })));
  assert.equal(logout.href.split("?")[0], `${issuer}oidc/logout`);
  assert.equal(logout.searchParams.get("logout_hint"), "test-sid");
  assert.equal(logout.searchParams.get("post_logout_redirect_uri"), origin);
  assert.equal(browser.cookies.size, 0);
  assert.equal(redirectLocation(await browser.request("/chores")), "/");
});

test("expired and altered session cookies require reauthentication", async (context) => {
  const altered = client();
  const expired = client();
  assert.equal(redirectLocation(await altered.request(prepareCode(await start(altered)))), "/");
  assert.equal(redirectLocation(await expired.request(prepareCode(await start(expired, "/signup"), { expiresIn: 20 }))), "/");

  const name = "__Host-roomies-session";
  const apiStart = backend.requests.length;
  const token = altered.cookies.get(name).split(".");
  token[3] = `${token[3][0] === "A" ? "B" : "A"}${token[3].slice(1)}`;
  altered.cookies.set(name, token.join("."));
  assert.equal(redirectLocation(await altered.request("/chores")), "/?auth=expired");
  assert.match(await (await altered.request("/")).text(), /Bitte melde dich erneut an/);

  context.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  context.mock.timers.tick(21_000);
  assert.deepEqual(await (await expired.request("/chores/__data.json")).json(), {
    type: "redirect", status: 303, location: "/?auth=expired",
  });
  assert.match(await (await expired.request("/?auth=expired")).text(), /Bitte melde dich erneut an/);
  assert.equal(backend.requests.length, apiStart);
});

test("an encrypted session without an access token cannot reach the API", async () => {
  const browser = await signedInBrowser();
  const name = "__Host-roomies-session";
  const key = Buffer.from(process.env.AUTH_SESSION_SECRET, "base64url");
  const { payload, protectedHeader } = await jwtDecrypt(browser.cookies.get(name), key);
  delete payload.accessToken;
  browser.cookies.set(name, await new EncryptJWT(payload).setProtectedHeader(protectedHeader).encrypt(key));

  const apiStart = backend.requests.length;
  const redirect = redirectLocation(await browser.request("/shopping"));
  assert.equal(redirect, "/?auth=expired");
  assert.match(await (await browser.request(redirect)).text(), /Bitte melde dich erneut an/);
  assert.equal(backend.requests.length, apiStart);
});

test("every page loads its API data with the current session's token", async () => {
  const browser = await signedInBrowser();
  const demoStartCount = demoBackend.requests.length;
  const cases = [
    ["/?householdId=household-1&memberId=member-1", /Shared groceries/, ["/api/households", "/api/members", "/api/chores", "/api/shopping-items", "/api/expense-shares", "/api/expenses/expense-1"]],
    ["/chores?householdId=household-1&status=OPEN", /Sweep the kitchen/, ["/api/households", "/api/members", "/api/chores", "/api/chore-rotations", "/api/chores/chore-2"]],
    ["/shopping?householdId=household-1", /Test milk/, ["/api/households", "/api/shopping-items"]],
    ["/finances?householdId=household-1", /Shared groceries/, ["/api/households", "/api/members", "/api/expenses", "/api/expenses", "/api/expense-shares"]],
    ["/members?householdId=household-1", /Test Member/, ["/api/households", "/api/members"]],
    ["/household?householdId=household-1", /Test Household/, ["/api/households"]],
  ];
  for (const [path, content, endpoints] of cases) {
    const apiStart = backend.requests.length;
    const response = await browser.request(path);
    assert.equal(response.status, 200, path);
    const html = await response.text();
    assert.match(html, content, path);
    assert.equal(html.includes(apiToken), false, path);
    assertApiRequests(apiStart, apiToken, endpoints.map((endpoint) => `GET ${endpoint}`));
  }
  assert.equal(demoBackend.requests.length, demoStartCount);
});

test("concurrent requests keep different users' API tokens isolated", async () => {
  const [first, second] = await Promise.all([
    signedInBrowser(), signedInBrowser({ accessToken: secondApiToken, subject: "auth0|other-test-subject" }),
  ]);
  const apiStart = backend.requests.length;
  const [open, bought] = await Promise.all([
    first.request("/shopping?householdId=household-1&status=OPEN"),
    second.request("/shopping?householdId=household-1&status=BOUGHT"),
  ]);
  assert.match(await open.text(), /Test milk/);
  assert.equal(bought.status, 200);
  assert.doesNotMatch(await bought.text(), /Test milk/);
  const requests = backend.requests.slice(apiStart);
  const households = requests.filter(({ path }) => path === "/api/households");
  assert.deepEqual(households.map(({ authorization }) => authorization).sort(),
    [`Bearer ${apiToken}`, `Bearer ${secondApiToken}`].sort());
  const itemCalls = requests.filter(({ path }) => path === "/api/shopping-items");
  assert.equal(requests.length, 4);
  assert.equal(itemCalls.length, 2);
  assert.deepEqual(Object.fromEntries(itemCalls.map(({ params, authorization }) => [params.status, authorization])), {
    OPEN: `Bearer ${apiToken}`, BOUGHT: `Bearer ${secondApiToken}`,
  });
});

test("all existing form actions authenticate their API calls and preserve request parameters", async () => {
  const browser = await signedInBrowser({ accessToken: secondApiToken });
  const household = "householdId=household-1";
  const acting = `${household}&actingMemberId=member-1`;
  const cases = [
    ["/household?/createHousehold", { name: "Test WG", address: "Street 1", place: "Winterthur" }, "POST /api/households", []],
    [`/members?${household}&/createMember`, { name: "New member", email: "new@example.test" }, "POST /api/members", []],
    [`/shopping?${household}&/createItem`, { name: "Coffee" }, "POST /api/shopping-items", []],
    [`/shopping?${household}&/buyItem`, { itemId: "item-1" }, "PUT /api/shopping-items/item-1/buy", ["/api/shopping-items"]],
    [`/chores?${household}&/createChore`, { title: "One time", points: "2", deadline: "2026-12-01" }, "POST /api/chores", []],
    [`/chores?${household}&/createChore`, [["title", "Weekly"], ["points", "2"], ["recurrence", "weekly"], ["weekday", "SUNDAY"], ["memberIds", "member-2"], ["memberIds", "member-1"]], "POST /api/chore-rotations", ["/api/members"]],
    [`/chores?${household}&/assignChore`, { choreId: "chore-1", memberId: "member-2" }, "PUT /api/chores/chore-1/assign", ["/api/chores", "/api/members"]],
    [`/chores?${acting}&/completeChore`, { choreId: "chore-2" }, "PUT /api/chores/chore-2/complete", ["/api/chores", "/api/members"]],
    [`/finances?${acting}&/createExpense`, { title: "Coffee", amount: "12.50", date: "2026-11-29", createdByMemberId: "member-2", memberIds: "member-1" }, "POST /api/expenses", ["/api/members"]],
    [`/finances?${acting}&/confirmPayment`, { expenseId: "expense-1", shareId: "share-1" }, "PUT /api/expense-shares/share-1/pay", ["/api/members", "/api/expenses", "/api/expenses", "/api/expense-shares"]],
  ];
  const start = backend.requests.length;
  for (const [path, fields, mutation, reads] of cases) {
    const apiStart = backend.requests.length;
    const result = await (await submit(browser, path, fields)).json();
    assert.equal(result.type, "success", `${path}: ${result.data}`);
    assertApiRequests(apiStart, secondApiToken, [...reads.map((endpoint) => `GET ${endpoint}`), mutation]);
  }
  const requests = backend.requests.slice(start);
  const mutation = (path) => requests.find((request) => request.method !== "GET" && request.path === path);
  assert.equal(mutation("/api/shopping-items/item-1/buy").body, null);
  assert.deepEqual(mutation("/api/chore-rotations").body.memberIds, ["member-2", "member-1"]);
  assert.deepEqual(mutation("/api/chores/chore-1/assign").params, { memberId: "member-2" });
  assert.deepEqual(mutation("/api/chores/chore-2/complete").params, { memberId: "member-1" });
  assert.equal(mutation("/api/expenses").body.amount, 12.5);
  assert.deepEqual(mutation("/api/expenses").body.memberIds, ["member-1"]);
  assert.deepEqual(mutation("/api/expense-shares/share-1/pay").body, { memberId: "member-1" });
});

test("401 and 403 produce distinct load and form messages without exposing backend errors", async () => {
  const browser = await signedInBrowser();
  const path = "/shopping?householdId=household-1";
  for (const [status, message] of [[401, /Log out and sign in again/], [403, /You do not have permission/]]) {
    backend.failures.set("GET /api/shopping-items", status);
    backend.failures.set("POST /api/shopping-items", status);
    try {
      const html = await (await browser.request(path)).text();
      assert.match(html, message);
      assert.doesNotMatch(html, /Private backend diagnostic|test-api-token/);
      const action = await (await submit(browser, `${path}&/createItem`, { name: "Coffee" })).json();
      assert.equal(action.type, "failure");
      assert.equal(action.status, status);
      assert.match(action.data, message);
      assert.doesNotMatch(action.data, /Private backend diagnostic|test-api-token/);
    } finally {
      backend.failures.clear();
    }
  }
  assert.match(await (await browser.request(path)).text(), /Test milk/);
});

test("failed detail requests show authorization messages alongside available data", async () => {
  const browser = await signedInBrowser();
  backend.failures.set("GET /api/expenses/expense-1", 403);
  backend.failures.set("GET /api/chores/chore-2", 401);
  try {
    const dashboard = await (await browser.request("/?householdId=household-1&memberId=member-1")).text();
    assert.match(dashboard, /Zahlungsanteil/);
    assert.match(dashboard, /Du hast keine Berechtigung für diese Anfrage/);
    const chores = await (await browser.request("/chores?householdId=household-1&status=OPEN")).text();
    assert.match(chores, /Kitchen rotation/);
    assert.match(chores, /Log out and sign in again/);

    backend.failures.set("GET /api/expense-shares", 403);
    const finances = await (await browser.request("/finances?householdId=household-1")).text();
    assert.match(finances, /Shared groceries/);
    assert.match(finances, /You do not have permission/);
  } finally {
    backend.failures.clear();
  }
});

test("the Demo form requires the correct password and a same-origin submission", async () => {
  const browser = client();
  const page = await browser.request("/demo/unlock?environment=DEMO");
  assert.equal(page.status, 200);
  assert.match(await page.text(), /name="password"[^>]*type="password"/);
  assert.equal(browser.cookies.has("__Host-roomies-transaction"), false);

  assert.equal((await unlock(browser, demoPassword, "https://other.test")).status, 403);
  const denied = await unlock(browser, "wrong password");
  assert.equal(denied.status, 400);
  const html = await denied.text();
  assert.match(html, /Demo access password is incorrect/);
  assert.doesNotMatch(html, /wrong password|scrypt:/);
  assert.equal(browser.cookies.has("__Host-roomies-transaction"), false);

  const granted = await unlock(browser, demoPassword);
  const authorization = authorizationParams(granted);
  const { payload } = await decryptCookie(browser, "transaction");
  assert.equal(payload.environment, "DEMO");
  assert.equal(payload.state, authorization.get("state"));
  assert.ok(payload.exp <= Math.floor(Date.now() / 1000) + 600);
  assert.equal(browser.cookies.has("__Host-roomies-session"), false);
  assert.equal(redirectLocation(await browser.request("/shopping")), "/");
});

test("URL and browser-supplied cookies cannot select Demo without the password", async () => {
  const browser = client();
  browser.cookies.set("demo", "true");
  browser.cookies.set("environment", "DEMO");
  const realStart = await start(browser, "/login?environment=DEMO&mode=DEMO&demo=true");
  const transaction = await decryptCookie(browser, "transaction");
  assert.equal(transaction.payload.environment, "REAL");
  const signup = await start(browser, "/signup?environment=DEMO");
  assert.equal((await decryptCookie(browser, "transaction")).payload.environment, "REAL");
  assert.notEqual(signup.get("state"), realStart.get("state"));
  assert.equal(redirectLocation(await browser.request(`${prepareCode(signup)}&environment=DEMO`)), "/");
  assert.equal((await decryptCookie(browser, "session")).payload.environment, "REAL");
  assert.equal(redirectLocation(await browser.request("/demo/unlock")), "/");
  assert.equal(redirectLocation(await unlock(browser, demoPassword)), "/");
  assert.equal(browser.cookies.has("__Host-roomies-transaction"), false);
});

test("invalid or missing environment in an authenticated cookie fails closed", async () => {
  const key = Buffer.from(process.env.AUTH_SESSION_SECRET, "base64url");
  const realStart = backend.requests.length;
  const demoStart = demoBackend.requests.length;
  for (const environment of [undefined, "UNRECOGNIZED"]) {
    const browser = await signedInBrowser();
    const { payload, protectedHeader } = await decryptCookie(browser, "session");
    payload.environment = environment;
    browser.cookies.set("__Host-roomies-session", await new EncryptJWT(payload).setProtectedHeader(protectedHeader).encrypt(key));
    const entry = redirectLocation(await browser.request("/shopping"));
    assert.equal(entry, "/?auth=expired");
    assert.match(await (await browser.request(entry)).text(), /Welcome to Roomies!/);
  }
  assert.equal(backend.requests.length, realStart);
  assert.equal(demoBackend.requests.length, demoStart);

  const callbackBrowser = client();
  const params = await start(callbackBrowser);
  const { payload, protectedHeader } = await decryptCookie(callbackBrowser, "transaction");
  delete payload.environment;
  callbackBrowser.cookies.set("__Host-roomies-transaction", await new EncryptJWT(payload).setProtectedHeader(protectedHeader).encrypt(key));
  const beforeExchange = tokenRequests;
  assert.equal(redirectLocation(await callbackBrowser.request(prepareCode(params))), "/?auth=invalid-callback");
  assert.equal(tokenRequests, beforeExchange);
});

test("Demo authentication proof expires before a delayed callback", async (context) => {
  const browser = client();
  const auth = authorizationParams(await unlock(browser, demoPassword));
  const callback = prepareCode(auth);
  const beforeExchange = tokenRequests;
  context.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  context.mock.timers.tick(601_000);
  assert.equal(redirectLocation(await browser.request(callback)), "/?auth=invalid-callback");
  assert.equal(browser.cookies.size, 0);
  assert.equal(tokenRequests, beforeExchange);
});

test("Demo callback retains the selected environment and routes calls exclusively to its backend", async () => {
  const browser = client();
  const authorization = authorizationParams(await unlock(browser, demoPassword));
  const callback = prepareCode(authorization, { accessToken: secondApiToken, subject: "auth0|demo-owner" });
  assert.equal(redirectLocation(await browser.request(`${callback}&environment=REAL`)), "/");
  const { payload } = await decryptCookie(browser, "session");
  assert.equal(payload.environment, "DEMO");
  assert.equal(payload.accessToken, secondApiToken);
  assert.equal(browser.cookies.has("__Host-roomies-transaction"), false);

  const realStart = backend.requests.length;
  const demoStart = demoBackend.requests.length;
  const page = await (await browser.request("/?environment=REAL")).text();
  assert.match(page, /Active environment:<\/span>\s*Roomies Demo\s*<\/span>/);
  assert.match(page, /Roomies Dashboard/);
  assert.doesNotMatch(page, /other-test-api-token|scrypt:/);
  const shoppingPath = "/shopping?householdId=household-1&environment=REAL";
  assert.match(await (await browser.request(shoppingPath)).text(), /Test milk/);
  assert.equal((await (await submit(browser, `${shoppingPath}&/createItem`, { name: "Coffee" })).json()).type, "success");
  assert.equal((await (await submit(browser, `${shoppingPath}&/buyItem`, { itemId: "item-1" })).json()).type, "success");
  assertApiRequests(demoStart, secondApiToken, [
    "GET /api/households", "GET /api/households", "GET /api/shopping-items",
    "POST /api/shopping-items", "GET /api/shopping-items", "PUT /api/shopping-items/item-1/buy",
  ], demoBackend);
  assert.equal(backend.requests.length, realStart);

  demoBackend.failures.set("GET /api/households", 403);
  try {
    const denied = await (await browser.request("/")).text();
    assert.match(denied, /Dieses Auth0-Konto hat keinen Zugriff auf Roomies Demo/);
  } finally {
    demoBackend.failures.clear();
  }
});

test("concurrent Real and Demo sessions keep their environment and Bearer token separate", async () => {
  const demo = client();
  const [real, demoGrant] = await Promise.all([signedInBrowser(), unlock(demo, demoPassword)]);
  const demoCode = prepareCode(authorizationParams(demoGrant), { accessToken: secondApiToken, subject: "auth0|demo-owner" });
  assert.equal(redirectLocation(await demo.request(demoCode)), "/");
  const realStart = backend.requests.length;
  const demoStart = demoBackend.requests.length;

  const results = await Promise.all([
    real.request("/shopping?householdId=household-1&environment=DEMO"),
    demo.request("/shopping?householdId=household-1&environment=REAL"),
  ]);
  for (const result of results) assert.match(await result.text(), /Test milk/);
  const paths = ["GET /api/households", "GET /api/shopping-items"];
  assertApiRequests(realStart, apiToken, paths);
  assertApiRequests(demoStart, secondApiToken, paths, demoBackend);
});

test("logout clears pending Demo proof and established Demo sessions", async () => {
  const browser = client();
  const pending = prepareCode(authorizationParams(await unlock(browser, demoPassword)));
  const pendingLogout = new URL(redirectLocation(await browser.request("/logout", { method: "POST", headers: { origin } })));
  assert.equal(pendingLogout.pathname, "/v2/logout");
  assert.equal(browser.cookies.size, 0);
  assert.equal(redirectLocation(await browser.request(pending)), "/?auth=invalid-callback");

  const code = prepareCode(authorizationParams(await unlock(browser, demoPassword)));
  assert.equal(redirectLocation(await browser.request(code)), "/");
  const logout = new URL(redirectLocation(await browser.request("/logout", { method: "POST", headers: { origin } })));
  assert.equal(logout.pathname, "/oidc/logout");
  assert.equal(browser.cookies.size, 0);
  assert.equal(redirectLocation(await browser.request("/shopping?environment=DEMO")), "/");
  assert.match(await (await browser.request("/")).text(), /Choose how you want to continue/);
});

test("Demo password attempts are limited even across new browser sessions", async (context) => {
  for (let attempt = 0; attempt < 5; attempt++) {
    assert.equal((await unlock(client(), "wrong password")).status, 400);
  }
  const browser = client();
  const limited = await unlock(browser, demoPassword);
  assert.equal(limited.status, 429);
  assert.match(await limited.text(), /Too many Demo password attempts/);
  assert.equal(browser.cookies.size, 0);

  context.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  context.mock.timers.tick(901_000);
  assert.ok(authorizationParams(await unlock(browser, demoPassword)).get("state"));
});

test("all palettes and light/dark preferences are restored on both entry screens and the dashboard", async () => {
  const guest = client();
  const real = await signedInBrowser();
  const demo = client();
  assert.equal(redirectLocation(await demo.request(prepareCode(authorizationParams(await unlock(demo, demoPassword))))), "/");
  const palettes = ["green", "blue", "yellow", "red", "orange", "violet"];

  for (const [browser, path] of [[guest, "/"], [guest, "/demo/unlock"], [real, "/"], [demo, "/"]]) {
    const response = await browser.request(path);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /id="roomies-theme-mode"/);
    assert.match(html, /id="roomies-theme-palette"/);
    const bootstrapTheme = html.match(/<script>\s*(try\s*\{[\s\S]*?)<\/script>/)?.[1];
    assert.ok(bootstrapTheme);
    for (const palette of palettes) {
      assert.ok(html.includes(`value="${palette}"`));
      for (const mode of ["light", "dark"]) {
        const dataset = { bsTheme: "light", roomiesPalette: "green" };
        runInNewContext(bootstrapTheme, {
          document: { documentElement: { dataset } },
          localStorage: { getItem: () => JSON.stringify({ mode, palette }) },
        });
        assert.deepEqual(dataset, { bsTheme: mode, roomiesPalette: palette });
      }
    }
  }
});
