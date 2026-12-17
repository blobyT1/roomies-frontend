import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { runInNewContext } from "node:vm";
import { EncryptJWT, exportJWK, generateKeyPair, jwtDecrypt, SignJWT } from "jose";
import { calculatePKCECodeChallenge } from "openid-client";
import { createDemoPasswordHash } from "#lib/server/demo-password.js";
import { validateDraft } from "#lib/ai-drafts.js";
import { previewSplit } from "../src/routes/finances/amounts.js";
import { createMockRoomiesApi, weatherFixture } from "./mock-roomies-api.js";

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
const backend = createMockRoomiesApi([apiToken, secondApiToken], { real: true });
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

async function signedInDemo(options) {
  const browser = client();
  const params = authorizationParams(await unlock(browser, demoPassword));
  assert.equal(redirectLocation(await browser.request(prepareCode(params, options))), "/");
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
  assert.doesNotMatch(html, /aria-label="Wetter im Haushalt"|href="\/weather"/);
  assert.equal((await browser.request("/api/weather?householdId=household-1")).status, 401);
  for (const path of ["/chores", "/shopping", "/finances", "/members", "/household", "/roomie-score", "/weather", "/onboarding"]) {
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
  assert.match(home, /Hallo, Test Member/);
  assert.match(home, /Active environment:<\/span>\s*Roomies\s*<\/span>/);
  assert.doesNotMatch(home, /test-api-token|test-client-secret|auth0\|test-subject/);
  const layoutData = await (await browser.request("/__data.json")).text();
  assert.match(layoutData, /Test Roomie/);
  assert.doesNotMatch(layoutData, /test-api-token|test-client-secret|auth0\|test-subject/);
  for (const path of ["/chores", "/shopping", "/finances", "/members", "/household", "/roomie-score"]) {
    assert.equal((await browser.request(path)).status, 200);
  }
  const mutation = await browser.request("/household?householdId=household-1&/createHousehold", {
    method: "POST", headers: { origin, accept: "application/json", "x-sveltekit-action": "true" },
    body: new URLSearchParams({ name: "Test WG", address: "Wiesenweg 1", place: "Winterthur" }),
  });
  const action = await mutation.json();
  assert.equal(action.type, "failure");
  assert.equal(action.status, 403);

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
    ["/?householdId=household-1&memberId=member-1", /Shared groceries/, ["/api/members", "/api/chores", "/api/shopping-items", "/api/expense-shares", "/api/expenses/expense-1", "/api/roomie-scores", "/api/roomie-scores"]],
    ["/chores?householdId=household-1&status=OPEN", /Sweep the kitchen/, ["/api/members", "/api/chores/paged", "/api/chore-rotations", "/api/chores/chore-2"]],
    ["/shopping?householdId=household-1", /Test milk/, ["/api/shopping-items/paged"]],
    ["/finances?householdId=household-1", /Shared groceries/, ["/api/members", "/api/expenses/paged"]],
    ["/members?householdId=household-1", /Test Member/, ["/api/members"]],
    ["/household?householdId=household-1", /Test Household/, ["/api/households/household-1"]],
    ["/roomie-score?householdId=household-1", /Meine Punkteabrechnung/, ["/api/chores", "/api/roomie-scores", "/api/roomie-scores/breakdown", "/api/roomie-scores/breakdown"]],
  ];
  for (const [path, content, endpoints] of cases) {
    const apiStart = backend.requests.length;
    const response = await browser.request(path);
    assert.equal(response.status, 200, path);
    const html = await response.text();
    assert.match(html, content, path);
    assert.equal(html.includes(apiToken), false, path);
    assertApiRequests(apiStart, apiToken, ["GET /api/onboarding/memberships", ...endpoints.map((endpoint) => `GET ${endpoint}`)]);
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
  const households = requests.filter(({ path }) => path === "/api/onboarding/memberships");
  assert.deepEqual(households.map(({ authorization }) => authorization).sort(),
    [`Bearer ${apiToken}`, `Bearer ${secondApiToken}`].sort());
  const itemCalls = requests.filter(({ path }) => path === "/api/shopping-items/paged");
  assert.equal(requests.length, 5);
  assert.equal(itemCalls.length, 2);
  assert.deepEqual(Object.fromEntries(itemCalls.map(({ params, authorization }) => [params.status, authorization])), {
    OPEN: `Bearer ${apiToken}`, BOUGHT: `Bearer ${secondApiToken}`,
  });
});

test("Shopping List page links preserve the Bought filter and recover from an empty last page", async (context) => {
  const browser = await signedInBrowser();
  const endpoint = "/api/shopping-items/paged";
  mockBackendResponse(context, `GET ${endpoint}`, ({ params }) => {
    assert.equal(params.status, "BOUGHT");
    const number = Number(params.pageNumber) - 1;
    const items = Array.from({ length: 6 }, (_, index) => ({
      id: `bought-${index + 1}`, householdId: "household-1", status: "BOUGHT", name: `Bought item ${index + 1}`,
    }));
    return [200, { content: items.slice(number * 5, (number + 1) * 5), totalPages: 2, number }];
  });

  const path = "/shopping?householdId=household-1&status=BOUGHT";
  const first = await (await browser.request(path)).text();
  assert.match(first, /Page 1 of 2/);
  assert.match(first, /Bought item 5/);
  assert.doesNotMatch(first, /Bought item 6/);
  assert.match(first, /status=BOUGHT&(?:amp;)?pageNumber=2/);
  const second = await (await browser.request(`${path}&pageNumber=2`)).text();
  assert.match(second, /Page 2 of 2/);
  assert.match(second, /Bought item 6/);
  assert.doesNotMatch(second, /Bought item 5/);
  assert.equal(redirectLocation(await browser.request(`${path}&pageNumber=3`)), `${path}&pageNumber=2`);
});

test("Finances keeps its filters, payment actions and household totals across pages", async (context) => {
  const browser = await signedInBrowser();
  mockBackendResponse(context, "GET /api/expenses/paged", ({ params }) => {
    assert.equal(params.filter, "my-debts");
    assert.equal(params.actingMemberId, undefined);
    const number = Number(params.pageNumber) - 1;
    const id = `expense-page-${number + 1}`;
    return [200, {
      page: { number, totalPages: 2, content: [{
        expense: { id, title: `Debt on page ${number + 1}`, amount: 12, date: "2026-11-21", createdByMemberId: "member-2" },
        shares: [{ id: "share-own", expenseId: id, memberId: "member-1", status: "OPEN", amountShare: 12 }],
      }] },
      householdTotals: { openCents: "12345", paidCents: "4200" },
      memberTotals: { openCents: "2400", paidCents: "0" },
    }];
  });
  const path = "/finances?householdId=household-1&filter=my-debts";
  const first = await (await browser.request(path)).text();
  assert.match(first, /Debt on page 1/);
  assert.match(first, /filter=my-debts&(?:amp;)?pageNumber=2/);
  const second = await (await browser.request(`${path}&pageNumber=2`)).text();
  assert.match(second, /Debt on page 2/);
  assert.match(second, /pageNumber=2&(?:amp;)?\/confirmPayment/);
  for (const page of [first, second]) {
    assert.match(page, /CHF 123\.45/);
    assert.match(page, /CHF 24\.00/);
  }
});

const chorePagePath = "/api/chores/paged";

function choreList(html) {
  return html.match(/<ul[^>]*aria-label="Household chores"[^>]*>[\s\S]*?<\/ul>/)?.[0] ?? "";
}

test("Chore pagination sends status filters and keeps rotation details outside the selected page", async () => {
  const browser = await signedInBrowser();
  const path = `/chores?${householdQuery}&status=OPEN`;
  const start = backend.requests.length;
  const first = await (await browser.request(path)).text();
  assert.match(first, /Page 1 of 2/);
  assert.match(choreList(first), /Take out recycling/);
  assert.match(choreList(first), /Clean bathroom/);
  assert.doesNotMatch(choreList(first), /Wash windows|Sweep the kitchen/);
  assert.match(first, /Current occurrence<\/span>[\s\S]*Sweep the kitchen/);
  assert.match(first, /href="\?householdId=household-1&amp;status=OPEN&amp;pageNumber=2" rel="next"/);
  const requests = assertApiRequests(start, apiToken, [
    membershipEndpoint, "GET /api/members", `GET ${chorePagePath}`, "GET /api/chore-rotations", "GET /api/chores/chore-2",
  ]);
  assert.deepEqual(requests.find(({ path }) => path === chorePagePath).params, {
    householdId: "household-1", status: "OPEN", pageNumber: "1",
  });

  const second = await (await browser.request(`${path}&pageNumber=2`)).text();
  assert.match(second, /Page 2 of 2/);
  assert.match(choreList(second), /Wash windows/);
  assert.doesNotMatch(choreList(second), /Take out recycling|Clean bathroom/);
  assert.equal(choreList(first).match(/<li\b/g)?.length, 5);
  assert.equal(choreList(second).match(/<li\b/g)?.length, 1);
  assert.match(second, /status=OPEN&amp;pageNumber=2&amp;\/assignToMe/);
  assert.match(second, /status=OPEN&amp;pageNumber=2&amp;\/createChore/);
  assert.match(second, /href="\?householdId=household-1&amp;status=ASSIGNED">ASSIGNED/);
  assert.deepEqual(backend.requests.findLast(({ path }) => path === chorePagePath).params, {
    householdId: "household-1", status: "OPEN", pageNumber: "2",
  });

  for (const [status, expected] of [["", /Take out recycling/], ["ASSIGNED", /Water the plants/], ["DONE", /No chores match this status/]]) {
    const query = status ? `&status=${status}` : "";
    assert.match(await (await browser.request(`/chores?${householdQuery}${query}`)).text(), expected);
    const params = backend.requests.findLast(({ path }) => path === chorePagePath).params;
    assert.deepEqual(params, { householdId: "household-1", pageNumber: "1", ...(status ? { status } : {}) });
  }

  assert.equal(redirectLocation(await browser.request(`${path}&pageNumber=3`)), `${path}&pageNumber=2`);
  assert.equal(redirectLocation(await browser.request(`/chores?${householdQuery}&status=DONE&pageNumber=2`)),
    `/chores?${householdQuery}&status=DONE`);
  assert.match(await (await browser.request(`${path}&pageNumber=-5`)).text(), /Page 1 of 2/);
  assert.equal(backend.requests.findLast(({ path }) => path === chorePagePath).params.pageNumber, "1");
});

test("Personal chore pages use the REAL membership or a validated DEMO acting member", async () => {
  const real = await signedInBrowser();
  const demo = await signedInDemo({ accessToken: secondApiToken });
  const path = `/chores?${householdQuery}&status=MINE`;
  const realPage = choreList(await (await real.request(`${path}&actingMemberId=member-2&assignedMemberId=member-2`)).text());
  assert.match(realPage, /Sweep the kitchen/);
  assert.doesNotMatch(realPage, /Water the plants|Assign to me/);
  assert.match(realPage, /\/completeChore/);
  assert.deepEqual(backend.requests.findLast(({ path }) => path === chorePagePath).params, {
    householdId: "household-1", status: "ASSIGNED", assignedMemberId: "member-1", pageNumber: "1",
  });

  const demoPage = choreList(await (await demo.request(`${path}&actingMemberId=member-2`)).text());
  assert.match(demoPage, /Water the plants/);
  assert.doesNotMatch(demoPage, /Sweep the kitchen/);
  assert.deepEqual(demoBackend.requests.findLast(({ path }) => path === chorePagePath).params, {
    householdId: "household-1", status: "ASSIGNED", assignedMemberId: "member-2", pageNumber: "1",
  });

  const start = demoBackend.requests.length;
  for (const query of ["", "&actingMemberId=other-household-member"]) {
    const page = await (await demo.request(path + query)).text();
    assert.match(page, /Select an acting member to view their assigned chores/);
    assert.equal(choreList(page), "");
  }
  assert.ok(demoBackend.requests.slice(start).every(({ path }) => path !== chorePagePath));
});

test("Chore household and DEMO acting-member selectors reset the page and page links retain context", async (context) => {
  const extra = { householdId: "household-2", householdName: "Second Household", memberId: "second-roomie", memberName: "Second Roomie", role: "MEMBER" };
  isolateMemberships(context, apiToken, [...backend.memberships.get(`Bearer ${apiToken}`), extra]);
  mockBackendResponse(context, "GET /api/households", () => [200, [
    { id: "household-1", name: "Test Household" }, { id: "household-2", name: "Second Household" },
  ]], demoBackend);
  const real = await signedInBrowser();
  const demo = await signedInDemo();
  const path = `/chores?${householdQuery}&status=OPEN`;
  const selectorForm = (html, id) => html.match(/<form\b[\s\S]*?<\/form>/g)?.find((form) => form.includes(`id="${id}"`)) ?? "";
  const realPage = await (await real.request(`${path}&pageNumber=2`)).text();
  const realHousehold = selectorForm(realPage, "active-household");
  assert.match(realHousehold, /name="status" value="OPEN"/);
  assert.doesNotMatch(realHousehold, /name="pageNumber"/);
  await real.request("/chores?householdId=household-2&status=OPEN");
  assert.deepEqual(backend.requests.findLast(({ path }) => path === chorePagePath).params, {
    householdId: "household-2", status: "OPEN", pageNumber: "1",
  });

  const demoPath = `${path}&actingMemberId=member-1`;
  const demoFirst = await (await demo.request(demoPath)).text();
  assert.match(demoFirst, /href="\?householdId=household-1&amp;status=OPEN&amp;actingMemberId=member-1&amp;pageNumber=2" rel="next"/);
  const demoSecond = await (await demo.request(`${demoPath}&pageNumber=2`)).text();
  assert.match(demoSecond, /Page 2 of 2/);
  assert.match(demoSecond, /href="\?householdId=household-1&amp;status=OPEN&amp;actingMemberId=member-1" rel="prev"/);
  for (const id of ["household", "acting-member"]) {
    const form = selectorForm(demoSecond, id);
    assert.match(form, /name="status" value="OPEN"/);
    assert.doesNotMatch(form, /name="pageNumber"/);
  }
  assert.doesNotMatch(selectorForm(demoSecond, "household"), /name="actingMemberId"/);
  await demo.request(`${path}&actingMemberId=member-2`);
  assert.equal(demoBackend.requests.findLast(({ path }) => path === chorePagePath).params.pageNumber, "1");
  await demo.request("/chores?householdId=household-2&status=OPEN");
  assert.deepEqual(demoBackend.requests.findLast(({ path }) => path === chorePagePath).params, {
    householdId: "household-2", status: "OPEN", pageNumber: "1",
  });
});

test("Assign to me uses the verified REAL actor or selected DEMO actor and keeps manual assignment", async () => {
  const real = await signedInBrowser();
  const demo = await signedInDemo({ accessToken: secondApiToken });
  const path = `/chores?${householdQuery}&status=OPEN`;
  const realPage = choreList(await (await real.request(path)).text());
  assert.match(realPage, /Assign to me: Take out recycling/);
  assert.match(realPage, /name="memberId"/);
  const demoPage = choreList(await (await demo.request(path)).text());
  assert.doesNotMatch(demoPage, /Assign to me/);
  assert.match(demoPage, /name="memberId"/);
  const selectedDemoPage = choreList(await (await demo.request(`${path}&actingMemberId=member-2`)).text());
  assert.match(selectedDemoPage, /Assign to me: Take out recycling/);

  const target = "/api/chores/chore-1";
  for (const [browser, api, token, extra, actor] of [
    [real, backend, apiToken, [membershipEndpoint], "member-1"],
    [demo, demoBackend, secondApiToken, [], "member-2"],
  ]) {
    const start = api.requests.length;
    const response = await submit(browser, `${path}&actingMemberId=member-2&/assignToMe`, { choreId: "chore-1", memberId: "untrusted" });
    const result = await response.json();
    assert.equal(result.type, "success");
    assert.match(result.data, /Chore assigned to you/);
    const requests = assertApiRequests(start, token, [...extra, `GET ${target}`, "GET /api/members", `PUT ${target}/assign`], api);
    const mutation = requests.find(({ method }) => method === "PUT");
    assert.deepEqual(mutation.params, { memberId: actor });
    assert.equal(mutation.body, null);
  }
});

test("Ineligible self-assignment and completion are refused before the mutation", async (context) => {
  const real = await signedInBrowser();
  const demo = await signedInDemo();
  const path = `/chores?${householdQuery}`;
  mockBackendResponse(context, "GET /api/chores/foreign", () => [200, {
    id: "foreign", householdId: "household-2", status: "OPEN",
  }], demoBackend);
  mockBackendResponse(context, "GET /api/chores/open-recurring", () => [200, {
    id: "open-recurring", householdId: "household-1", status: "OPEN", rotationId: "rotation-1",
  }], demoBackend);
  const realStart = backend.requests.length;
  const demoStart = demoBackend.requests.length;
  for (const [browser, query, choreId, status, message] of [
    [demo, "", "chore-1", 400, /Select an acting member/],
    [demo, "&actingMemberId=foreign", "chore-1", 404, /unavailable/],
    [demo, "&actingMemberId=member-1", "foreign", 404, /unavailable/],
    [demo, "&actingMemberId=member-1", "open-recurring", 400, /assigned by their rotation/],
    [real, "", "chore-3", 400, /Only open chores can be assigned/],
    [real, "", "unknown", 404, /unavailable/],
  ]) {
    const result = await (await submit(browser, `${path}${query}&/assignToMe`, { choreId })).json();
    assert.equal(result.type, "failure");
    assert.equal(result.status, status);
    assert.match(result.data, message);
  }
  const completion = await (await submit(demo, `${path}&actingMemberId=member-2&/completeChore`, { choreId: "chore-2" })).json();
  assert.equal(completion.status, 400);
  assert.match(completion.data, /complete a chore assigned to you/);
  assert.ok(backend.requests.slice(realStart).every(({ method }) => method === "GET"));
  assert.ok(demoBackend.requests.slice(demoStart).every(({ method }) => method === "GET"));
});

test("Self-assignment moves an emptied filtered page to the last valid page", async (context) => {
  const browser = await signedInBrowser();
  const path = `/chores?${householdQuery}&status=OPEN`;
  let assigned = false;
  mockBackendResponse(context, "PUT /api/chores/chore-open-5/assign", () => {
    assigned = true;
    return [200, {}];
  });
  mockBackendResponse(context, `GET ${chorePagePath}`, ({ params }) => {
    if (!assigned) return null;
    const number = Number(params.pageNumber) - 1;
    const content = number === 0 ? Array.from({ length: 5 }, (_, i) => ({
      id: `remaining-${i}`, title: `Remaining chore ${i + 1}`, status: "OPEN",
      householdId: "household-1", points: 1, deadline: "2026-12-06",
    })) : [];
    return [200, { content, number, size: 5, totalPages: 1, totalElements: 5, first: number === 0, last: true }];
  });
  const second = `${path}&pageNumber=2`;
  assert.match(choreList(await (await browser.request(second)).text()), /Wash windows/);
  const response = await submitPage(browser, `${second}&/assignToMe`, { choreId: "chore-open-5" });
  assert.equal(assigned, true);
  assert.equal(redirectLocation(response), path);
  const first = await (await browser.request(path)).text();
  assert.match(first, /Page 1 of 1/);
  assert.match(choreList(first), /Remaining chore 5/);
  assert.doesNotMatch(choreList(first), /Wash windows/);
});

test("all existing Demo form actions authenticate their API calls and preserve request parameters", async () => {
  const browser = await signedInDemo({ accessToken: secondApiToken });
  const household = "householdId=household-1";
  const acting = `${household}&actingMemberId=member-1`;
  const cases = [
    ["/household?/createHousehold", { name: "Test WG", address: "Street 1", place: "Winterthur" }, "POST /api/households", []],
    [`/members?${household}&/createMember`, { name: "New member", email: "new@example.test" }, "POST /api/members", []],
    [`/shopping?${household}&/createItem`, { name: "Coffee", points: "1" }, "POST /api/shopping-items", []],
    [`/shopping?${household}&/buyItem`, { itemId: "item-1" }, "PUT /api/shopping-items/item-1/buy", ["/api/shopping-items/item-1"]],
    [`/chores?${household}&/createChore`, { title: "One time", points: "3", deadline: "2026-12-01" }, "POST /api/chores", []],
    [`/chores?${household}&/createChore`, [["title", "Weekly"], ["points", "5"], ["recurrence", "weekly"], ["weekday", "SUNDAY"], ["memberIds", "member-2"], ["memberIds", "member-1"]], "POST /api/chore-rotations", ["/api/members"]],
    [`/chores?${household}&/assignChore`, { choreId: "chore-1", memberId: "member-2" }, "PUT /api/chores/chore-1/assign", ["/api/chores/chore-1", "/api/members"]],
    [`/chores?${acting}&/completeChore`, { choreId: "chore-2" }, "PUT /api/chores/chore-2/complete", ["/api/chores/chore-2", "/api/members"]],
    [`/finances?${acting}&/createExpense`, { title: "Coffee", amount: "12.50", date: "2026-11-29", createdByMemberId: "member-2", memberIds: "member-1" }, "POST /api/expenses", ["/api/members"]],
    [`/finances?${acting}&/confirmPayment`, { expenseId: "expense-1", shareId: "share-1" }, "PUT /api/expense-shares/share-1/pay", ["/api/members", "/api/expenses/expense-1", "/api/expense-shares"]],
  ];
  const start = demoBackend.requests.length;
  for (const [path, fields, mutation, reads] of cases) {
    const apiStart = demoBackend.requests.length;
    const result = await (await submit(browser, path, fields)).json();
    assert.equal(result.type, "success", `${path}: ${result.data}`);
    assertApiRequests(apiStart, secondApiToken, [...reads.map((endpoint) => `GET ${endpoint}`), mutation], demoBackend);
  }
  const requests = demoBackend.requests.slice(start);
  const mutation = (path) => requests.find((request) => request.method !== "GET" && request.path === path);
  assert.deepEqual(mutation("/api/shopping-items/item-1/buy").body, {});
  assert.equal(mutation("/api/chores").body.points, 3);
  assert.equal(mutation("/api/chore-rotations").body.points, 5);
  assert.equal(mutation("/api/chore-rotations").body.weekday, "SUNDAY");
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
    backend.failures.set("GET /api/shopping-items/paged", status);
    backend.failures.set("GET /api/expenses/paged", status);
    backend.failures.set("POST /api/shopping-items", status);
    try {
      const html = await (await browser.request(path)).text();
      assert.match(html, message);
      assert.doesNotMatch(html, /Private backend diagnostic|test-api-token/);
      const finances = await (await browser.request("/finances?householdId=household-1")).text();
      assert.match(finances, message);
      assert.doesNotMatch(finances, /Private backend diagnostic|test-api-token|Shared groceries/);
      const action = await (await submit(browser, `${path}&/createItem`, { name: "Coffee", points: "1" })).json();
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
  assert.equal((await (await submit(browser, `${shoppingPath}&/createItem`, { name: "Coffee", points: "1" })).json()).type, "success");
  assert.equal((await (await submit(browser, `${shoppingPath}&/buyItem`, { itemId: "item-1" })).json()).type, "success");
  assertApiRequests(demoStart, secondApiToken, [
    "GET /api/households", "GET /api/households", "GET /api/shopping-items/paged", "GET /api/members",
    "POST /api/shopping-items", "GET /api/shopping-items/item-1", "PUT /api/shopping-items/item-1/buy",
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
  const paths = ["GET /api/households", "GET /api/shopping-items/paged", "GET /api/members"];
  assertApiRequests(realStart, apiToken, ["GET /api/onboarding/memberships", "GET /api/shopping-items/paged"]);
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

const membershipEndpoint = "GET /api/onboarding/memberships";
const householdQuery = "householdId=household-1";
const profile = { displayName: "New Roomie", email: "roomie@example.test" };
const initialCode = "a987654321abcdef0123456789abcdef";
const expiry = "2026-12-31T12:00:00Z";

function submitPage(browser, path, fields) {
  return browser.request(path, { method: "POST", headers: { origin, accept: "text/html" }, body: new URLSearchParams(fields) });
}

function isolateMemberships(context, token, memberships) {
  const key = `Bearer ${token}`;
  const original = backend.memberships.get(key);
  context.after(() => backend.memberships.set(key, original));
  backend.memberships.set(key, memberships);
  return key;
}

function mockBackendResponse(context, endpoint, response, api = backend) {
  api.overrides.set(endpoint, response);
  context.after(() => api.overrides.delete(endpoint));
}

test("The super-admin directory requires a REAL account approved by the backend", async () => {
  const real = await signedInBrowser();
  const demo = await signedInDemo();
  assert.equal(redirectLocation(await client().request("/super-admin")), "/");
  assert.equal((await real.request("/super-admin")).status, 403);
  assert.equal((await demo.request("/super-admin")).status, 403);
  assert.doesNotMatch(await (await real.request("/")).text(), /href="\/super-admin"/);
  const denied = await submitPage(real, "/super-admin?householdId=household-1&/start", {
    householdId: "household-1", memberId: "member-1",
  });
  assert.equal(denied.status, 403);
  assert.ok(!real.cookies.has("__Host-roomies-super-admin"));
});

test("Super-admin selection uses the REAL application as the selected member and rejects stale forms", async (context) => {
  const adminToken = isolateMemberships(context, secondApiToken, []);
  backend.superAdmins.add(adminToken);
  context.after(() => backend.superAdmins.delete(adminToken));
  const browser = await signedInBrowser({ accessToken: secondApiToken, subject: "auth0|super-admin" });
  assert.equal(redirectLocation(await browser.request("/")), "/onboarding");
  assert.match(await (await browser.request("/onboarding")).text(), /href="\/super-admin"/);

  const directory = await browser.request("/super-admin?householdId=household-1");
  assert.equal(directory.status, 200);
  assert.match(await directory.text(), /Als Second Member öffnen/);
  const selectMember = (memberId) => submitPage(browser, "/super-admin?householdId=household-1&/start", {
    householdId: "household-1", memberId,
  });
  assert.equal((await selectMember("member-from-another-household")).status, 403);
  assert.equal(redirectLocation(await selectMember("member-1")), "/?householdId=household-1");
  const { payload } = await decryptCookie(browser, "super-admin");
  const page = await browser.request("/shopping?householdId=household-1");
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /Du handelst als Test Member in Test Household/);
  assert.ok(html.includes(`adminContext=${payload.scope}`));

  const path = `/shopping?householdId=household-1&adminContext=${payload.scope}&/buyItem`;
  const start = backend.requests.length;
  const bought = await submit(browser, path, { itemId: "item-1", memberId: "ignored-form-member" });
  assert.equal((await bought.json()).type, "success");
  const requests = assertApiRequests(start, secondApiToken, [membershipEndpoint,
    "GET /api/shopping-items/item-1", "PUT /api/shopping-items/item-1/buy"]);
  assert.ok(requests.every(({ actingMemberId }) => actingMemberId === "member-1"));
  assert.deepEqual(requests.find(({ method }) => method === "PUT").body, {});

  assert.equal(redirectLocation(await selectMember("member-2")), "/?householdId=household-1");
  const staleStart = backend.requests.length;
  assert.equal((await submit(browser, path, { itemId: "item-1" })).status, 409);
  assert.equal(backend.requests.length, staleStart);

  const originalMode = await submitPage(browser, "/super-admin?/stop", {});
  assert.equal(redirectLocation(originalMode), "/");
  assert.ok(!browser.cookies.has("__Host-roomies-super-admin"));
  assert.equal(redirectLocation(await browser.request("/")), "/onboarding");
});

const chatPath = "/api/ai/chat";
const chatEndpoint = `POST ${chatPath}`;

test("Weather forwards the verified token to the selected REAL or DEMO backend", async () => {
  const real = await signedInBrowser();
  const demo = await signedInDemo({ accessToken: secondApiToken });
  const realStart = backend.requests.length;
  const demoStart = demoBackend.requests.length;
  const path = "/api/weather?householdId=household-1";
  const realWeather = await real.request(path);
  const demoWeather = await demo.request(path);
  for (const response of [realWeather, demoWeather]) {
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control"), /private.*no-store/);
    assert.deepEqual(await response.json(), weatherFixture());
  }
  assertApiRequests(realStart, apiToken, [membershipEndpoint, "GET /api/households/household-1/weather"]);
  assertApiRequests(demoStart, secondApiToken, ["GET /api/households", "GET /api/households/household-1/weather"], demoBackend);
});

test("Weather rejects invalid and foreign household IDs and uses the current REAL selection", async (context) => {
  const [primary] = backend.memberships.get(`Bearer ${apiToken}`);
  isolateMemberships(context, apiToken, [primary, { ...primary,
    householdId: "household-2", householdName: "Other WG", memberId: "member-3" }]);
  mockBackendResponse(context, "GET /api/households/household-2/weather", () => [200, weatherFixture("Zürich")]);
  const real = await signedInBrowser();
  const demo = await signedInDemo();

  assert.equal((await real.request("/api/weather")).status, 400);
  assert.equal((await real.request("/api/weather?householdId=..%2Fmembers")).status, 400);
  const start = backend.requests.length;
  assert.equal((await real.request("/api/weather?householdId=foreign")).status, 403);
  assert.equal((await real.request("/api/weather?householdId=household-2")).status, 403);
  assertApiRequests(start, apiToken, [membershipEndpoint, membershipEndpoint]);
  const demoStart = demoBackend.requests.length;
  assert.equal((await demo.request("/api/weather?householdId=foreign")).status, 403);
  assertApiRequests(demoStart, apiToken, ["GET /api/households"], demoBackend);

  assert.equal((await real.request("/weather?householdId=household-2")).status, 200);
  assert.equal((await real.request("/api/weather?householdId=household-1")).status, 403);
  const response = await real.request("/api/weather?householdId=household-2");
  assert.equal(response.status, 200);
  assert.equal((await response.json()).location.name, "Zürich");
});

test("Dashboard and Weather page render independently of an unavailable weather provider", async (context) => {
  mockBackendResponse(context, "GET /api/households/household-1/weather", () => [503, { message: "internal provider error" }]);
  const browser = await signedInBrowser();
  const start = backend.requests.length;
  const dashboard = await browser.request("/");
  assert.equal(dashboard.status, 200);
  const html = await dashboard.text();
  assert.match(html, /aria-label="Wetter im Haushalt"/);
  assert.match(html, /href="\/weather\?householdId=household-1"/);
  assert.match(html, /Weather data by Open-Meteo/);
  assert.match(html, /Test milk/);
  const detail = await browser.request("/weather");
  assert.equal(detail.status, 200);
  assert.match(await detail.text(), /aria-label="Wettervorhersage"/);
  assert.ok(backend.requests.slice(start).every(({ path }) => !path.endsWith("/weather")));

  const failure = await browser.request("/api/weather?householdId=household-1");
  assert.equal(failure.status, 503);
  assert.deepEqual(await failure.json(), { code: "WEATHER_UNAVAILABLE" });
});

test("Weather preserves onboarding and the DEMO dashboard selection", async (context) => {
  isolateMemberships(context, apiToken, []);
  const real = await signedInBrowser();
  assert.equal(redirectLocation(await real.request("/weather")), "/onboarding");
  assert.equal((await real.request("/api/weather?householdId=household-1")).status, 403);

  const demo = await signedInDemo();
  const unselected = await (await demo.request("/weather")).text();
  assert.match(unselected, /Wähle einen Haushalt aus/);
  assert.doesNotMatch(unselected, /aria-label="Wettervorhersage"/);
  const dashboard = await (await demo.request("/?householdId=household-1&memberId=member-1")).text();
  assert.match(dashboard, /href="\/weather\?householdId=household-1&amp;memberId=member-1"/);
  const detail = await (await demo.request("/weather?householdId=household-1&memberId=member-1")).text();
  assert.match(detail, /href="\/\?householdId=household-1&amp;memberId=member-1"/);
  assert.match(detail, /Weather data by Open-Meteo/);
});

test("Weather exposes a safe location status for missing and ambiguous places", async (context) => {
  let code = "LOCATION_UNAVAILABLE";
  mockBackendResponse(context, "GET /api/households/household-1/weather", () => [422, { code, message: "private error" }]);
  const real = await signedInBrowser();
  for (const expected of ["LOCATION_UNAVAILABLE", "LOCATION_AMBIGUOUS"]) {
    code = expected;
    const response = await real.request("/api/weather?householdId=household-1");
    assert.equal(response.status, 422);
    assert.deepEqual(await response.json(), { code: expected });
  }
});

function chatRequest(browser, body, { path = chatPath, headers = {} } = {}) {
  return browser.request(path, {
    method: "POST",
    headers: { origin, "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

test("Chat forwards only the current turn with the verified REAL or DEMO session token", async (context) => {
  const [real, demo] = await Promise.all([
    signedInBrowser(), signedInDemo({ accessToken: secondApiToken }),
  ]);
  const input = { householdId: "household-1", conversationId: randomUUID(), message: "Welche Aufgaben sind noch offen?" };
  const reply = "Die Küche ist noch offen. <b>Plain text.</b>";
  mockBackendResponse(context, chatEndpoint, () => [200, { reply, accessToken: apiToken, internal: "Gateway diagnostic" }]);
  const realStart = backend.requests.length;
  const demoStart = demoBackend.requests.length;
  const realResponse = await chatRequest(real, { ...input, history: ["previous"], token: "supplied token" },
    { headers: { authorization: `Bearer ${secondApiToken}` } });
  assert.equal(realResponse.status, 200);
  assert.match(realResponse.headers.get("cache-control"), /no-store/);
  assert.deepEqual(await realResponse.json(), { reply });
  const realCalls = assertApiRequests(realStart, apiToken, [membershipEndpoint, chatEndpoint]);
  assert.deepEqual(realCalls.find(({ path }) => path === chatPath).body, input);
  assert.equal(demoBackend.requests.length, demoStart);

  const nextTurn = { ...input, message: "Und im Badezimmer?" };
  const beforeDemo = backend.requests.length;
  const demoResponse = await chatRequest(demo, nextTurn, { headers: { authorization: `Bearer ${apiToken}` } });
  assert.equal(demoResponse.status, 200);
  assert.deepEqual(await demoResponse.json(), { reply: "In dieser WG ist noch eine Aufgabe offen." });
  const demoCalls = assertApiRequests(demoStart, secondApiToken, ["GET /api/households", chatEndpoint], demoBackend);
  assert.deepEqual(demoCalls.find(({ path }) => path === chatPath).body, nextTurn);
  assert.equal(backend.requests.length, beforeDemo);
});

test("Chat rejects unauthenticated and expired sessions and foreign origins before reaching the backend", async (context) => {
  const browser = await signedInBrowser({ expiresIn: 20 });
  const input = { householdId: "household-1", conversationId: randomUUID(), message: "Hallo" };
  const start = backend.requests.length;
  const anonymous = await chatRequest(client(), input, { headers: { authorization: `Bearer ${apiToken}` } });
  assert.equal(anonymous.status, 401);
  assert.match((await anonymous.json()).error, /Melde dich an/);
  const foreign = await chatRequest(browser, input, { headers: { origin: "https://foreign.test" } });
  assert.equal(foreign.status, 403);
  const missingOrigin = await browser.request(chatPath, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
  });
  assert.equal(missingOrigin.status, 403);

  context.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  context.mock.timers.tick(21_000);
  const expired = await chatRequest(browser, input);
  assert.equal(expired.status, 401);
  assert.match((await expired.json()).error, /abgelaufen/);
  assert.equal(backend.requests.length, start);
});

test("Chat validates JSON, household, UUID and the 2000-character message limit", async () => {
  const browser = await signedInBrowser();
  const input = { householdId: "household-1", conversationId: randomUUID(), message: "Hallo" };
  const start = backend.requests.length;
  for (const body of ["{", "null", {}, { ...input, householdId: " " }, { ...input, householdId: "x".repeat(129) },
    { ...input, conversationId: "bad-uuid" }, { ...input, conversationId: input.conversationId + "\n" },
    { ...input, message: " " }, { ...input, message: 42 }, { ...input, message: "x".repeat(2001) }]) {
    const response = await chatRequest(browser, body);
    assert.equal(response.status, 400);
    assert.equal(typeof (await response.json()).error, "string");
  }
  const contentType = await chatRequest(browser, input, { headers: { "content-type": "text/plain" } });
  assert.equal(contentType.status, 415);
  assert.equal(backend.requests.length, start);

  const longest = { ...input, message: "x".repeat(2000) };
  const accepted = await chatRequest(browser, longest);
  assert.equal(accepted.status, 200);
  assert.deepEqual(backend.requests.findLast(({ path }) => path === chatPath).body, longest);
});

test("Chat checks the active REAL household and validates the selected DEMO household", async (context) => {
  const extra = { householdId: "household-2", householdName: "Second Household", memberId: "member-3", memberName: "Test Member", role: "MEMBER" };
  isolateMemberships(context, apiToken, [...backend.memberships.get(`Bearer ${apiToken}`), extra]);
  const real = await signedInBrowser();
  const demo = await signedInDemo();
  const input = { householdId: "household-2", conversationId: randomUUID(), message: "Welche Aufgaben sind offen?" };
  const realStart = backend.requests.length;
  const demoStart = demoBackend.requests.length;
  const wrongReal = await chatRequest(real, input, { path: `${chatPath}?householdId=household-2` });
  assert.equal(wrongReal.status, 403);
  assertApiRequests(realStart, apiToken, [membershipEndpoint]);
  const wrongDemo = await chatRequest(demo, input);
  assert.equal(wrongDemo.status, 403);
  assertApiRequests(demoStart, apiToken, ["GET /api/households"], demoBackend);

  assert.equal((await real.request("/chores?householdId=household-2")).status, 200);
  assert.equal((await chatRequest(real, input)).status, 200);
  assert.deepEqual(backend.requests.findLast(({ path }) => path === chatPath).body, input);
});

test("Chat maps upstream failures, timeout responses and malformed replies to safe JSON errors", async (context) => {
  const browser = await signedInBrowser();
  const input = { householdId: "household-1", conversationId: randomUUID(), message: "Liste die Chores." };
  context.after(() => backend.failures.delete(chatEndpoint));
  for (const [upstream, expected, message] of [
    [401, 401, /Melde dich erneut an/], [403, 403, /WG/], [500, 502, /Versuche es erneut/],
    [502, 502, /Versuche es erneut/], [503, 503, /zurzeit nicht verfügbar/], [504, 504, /dauert zu lange/],
  ]) {
    backend.failures.set(chatEndpoint, upstream);
    const response = await chatRequest(browser, input);
    assert.equal(response.status, expected);
    const body = await response.json();
    assert.match(body.error, message);
    assert.doesNotMatch(body.error, /Private backend diagnostic|test-api-token|test-client-secret/);
    assert.deepEqual(Object.keys(body), ["error"]);
  }
  backend.failures.delete(chatEndpoint);
  mockBackendResponse(context, chatEndpoint, () => [200, { reply: " ", internal: "Private backend diagnostic" }]);
  const malformed = await chatRequest(browser, input);
  assert.equal(malformed.status, 502);
  assert.match((await malformed.json()).error, /keine gültige Antwort/);
});

const draftPath = "/api/ai/drafts";
const confirmDraftPath = draftPath + "/confirm";
const draftHousehold = "household-1";

async function generateDraft(browser, type, instruction = "Ein Entwurf für meine WG") {
  const response = await chatRequest(browser, { type, householdId: draftHousehold, instruction }, { path: draftPath });
  assert.equal(response.status, 200);
  return response.json();
}

function confirmDraft(browser, preview, fields = {}, overrides = {}) {
  return chatRequest(browser, { householdId: draftHousehold, type: preview.type, draftId: preview.draftId,
    draft: { ...preview.draft, ...fields }, ...overrides }, { path: confirmDraftPath });
}

test("All three draft kinds use the authenticated backend and an abandoned preview performs no creation", async () => {
  const real = await signedInBrowser();
  const start = backend.requests.length;
  const previews = [];
  for (const type of ["CHORE", "SHOPPING", "EXPENSE"]) {
    const preview = await generateDraft(real, type);
    assert.equal(preview.type, type);
    assert.match(preview.draftId, /^[0-9a-f-]{36}$/);
    previews.push(preview);
  }
  assert.equal(previews[0].draft.points, 5);
  assert.equal(previews[1].draft.quantity, "2 L");
  assert.equal(previews[2].verifiedCreator, "member-1");
  assert.deepEqual(previews[2].members.map(({ id, name }) => ({ id, name })), previews[2].members);
  const posts = backend.requests.slice(start).filter(({ method }) => method === "POST");
  assert.deepEqual(posts.map(({ path, body, authorization }) => [path, body.type, authorization]),
    ["CHORE", "SHOPPING", "EXPENSE"].map((type) => [draftPath, type, "Bearer " + apiToken]));
});

test("Invalid requests and another household are rejected before draft generation", async () => {
  const real = await signedInBrowser();
  const start = backend.requests.length;
  const input = { householdId: draftHousehold, type: "CHORE", instruction: "Abwasch" };
  const send = (browser, body, headers) => chatRequest(browser, body, { path: draftPath, headers });
  assert.equal((await send(client(), input)).status, 401);
  assert.equal((await send(real, input, { origin: "https://foreign.test" })).status, 403);
  assert.equal((await send(real, { ...input, type: "__proto__" })).status, 400);
  assert.equal((await send(real, { ...input, instruction: " " })).status, 400);
  assert.equal((await send(real, { ...input, instruction: "x".repeat(2001) })).status, 400);
  assert.equal((await send(real, { ...input, householdId: "household-2" })).status, 403);
  assert.equal(backend.requests.slice(start).filter(({ method }) => method === "POST").length, 0);
});

test("Edited chores and shopping items use the existing write endpoints only once per draft", async () => {
  const browser = await signedInBrowser();
  const chore = await generateDraft(browser, "CHORE");
  const item = await generateDraft(browser, "SHOPPING");
  const start = backend.requests.length;
  assert.equal((await confirmDraft(browser, chore, { deadline: "2026-02-30" })).status, 400);
  const fields = { title: "Küche abwischen", points: 3, notes: "<b>Sichtbarer Text</b>", assignedMemberId: "member-2" };
  const results = await Promise.all([confirmDraft(browser, chore, fields), confirmDraft(browser, chore, fields)]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409]);
  assert.match((await results.find(({ status }) => status === 201).json()).success, /erstellt/);
  assert.equal((await confirmDraft(browser, item, { name: "Milch", quantity: "3 L", status: "BOUGHT" })).status, 201);
  const posts = backend.requests.slice(start).filter(({ method }) => method === "POST");
  assert.deepEqual(posts.map(({ path, body }) => [path, body]), [
    ["/api/chores", { title: fields.title, points: 3, deadline: "2026-12-13", notes: fields.notes, householdId: draftHousehold }],
    ["/api/shopping-items", { name: "Milch", quantity: "3 L", points: 1, notes: "", householdId: draftHousehold }],
  ]);
});

test("Expense confirmation validates active participants and binds REAL and DEMO to separate creators", async (context) => {
  const real = await signedInBrowser();
  const demo = await signedInDemo({ accessToken: secondApiToken });
  const realPreview = await generateDraft(real, "EXPENSE");
  const demoPreview = await generateDraft(demo, "EXPENSE");
  assert.equal(demoPreview.verifiedCreator, null);
  const before = backend.requests.length;
  const beforeDemo = demoBackend.requests.length;
  const active = { id: "member-1", name: "Test Member", householdId: draftHousehold };
  mockBackendResponse(context, "GET /api/members", () => [200, [active,
    { id: "member-2", name: "Second Member", householdId: draftHousehold, status: "INACTIVE" },
    { id: "foreign", name: "Foreign Member", householdId: "household-2" },
  ]]);
  for (const memberIds of [[], ["member-2"], ["foreign"], ["member-1", "member-1"]]) {
    const invalid = await confirmDraft(real, realPreview, { memberIds });
    assert.equal(invalid.status, 400);
    assert.deepEqual((await invalid.json()).missingFields, ["memberIds"]);
  }
  assert.equal((await confirmDraft(real, realPreview, { memberIds: ["member-1"], amount: "30.001" })).status, 400);
  assert.equal((await confirmDraft(real, realPreview, {}, { householdId: "household-2" })).status, 403);
  assert.equal((await confirmDraft(demo, realPreview, { createdByMemberId: "member-2" })).status, 409);
  assert.equal((await confirmDraft(demo, demoPreview, { createdByMemberId: "foreign" })).status, 400);
  assert.equal((await confirmDraft(real, realPreview, { memberIds: ["member-1"], createdByMemberId: "foreign", amount: "44,70" })).status, 201);
  assert.equal((await confirmDraft(demo, demoPreview, { createdByMemberId: "member-2", memberIds: ["member-1", "member-2"] })).status, 201);
  const realWrites = backend.requests.slice(before).filter(({ path, method }) => path === "/api/expenses" && method === "POST");
  const demoWrites = demoBackend.requests.slice(beforeDemo).filter(({ path, method }) => path === "/api/expenses" && method === "POST");
  assert.equal(realWrites.length, 1);
  assert.equal(realWrites[0].body.createdByMemberId, "member-1");
  assert.equal(realWrites[0].body.amount, 44.7);
  assert.deepEqual(realWrites[0].body.memberIds, ["member-1"]);
  assert.equal(demoWrites.length, 1);
  assert.equal(demoWrites[0].authorization, "Bearer " + secondApiToken);
  assert.equal(demoWrites[0].body.createdByMemberId, "member-2");
  assert.deepEqual(demoWrites[0].body.memberIds, ["member-1", "member-2"]);
});

test("A rejected save allows correction while an uncertain save cannot be retried with the same draft", async (context) => {
  const real = await signedInBrowser();
  const first = await generateDraft(real, "SHOPPING");
  const second = await generateDraft(real, "SHOPPING");
  const endpoint = "POST /api/shopping-items";
  context.after(() => backend.failures.delete(endpoint));
  backend.failures.set(endpoint, 400);
  const rejected = await confirmDraft(real, first, { name: "Äpfel" });
  assert.equal(rejected.status, 400);
  assert.match((await rejected.json()).error, /Speichern abgelehnt/);
  backend.failures.delete(endpoint);
  assert.equal((await confirmDraft(real, first, { name: "Birnen" })).status, 201);
  assert.equal(backend.requests.findLast(({ path }) => path === "/api/shopping-items").body.name, "Birnen");

  backend.failures.set(endpoint, 500);
  const uncertain = await confirmDraft(real, second, { name: "Bananen" });
  assert.equal(uncertain.status, 502);
  assert.equal((await uncertain.json()).blocked, true);
  backend.failures.delete(endpoint);
  const count = backend.requests.filter(({ path }) => path === "/api/shopping-items").length;
  assert.equal((await confirmDraft(real, second, { name: "Bananen" })).status, 409);
  assert.equal(backend.requests.filter(({ path }) => path === "/api/shopping-items").length, count);
});

test("The editable preview validates required values and shows the same cent split order as creation", () => {
  assert.deepEqual(validateDraft("CHORE", { title: "Küche", points: 2 }).missingFields, ["points", "deadline"]);
  const edited = { title: "Putzmittel", amount: "10,00", date: "2026-12-12", memberIds: ["1", "2", "3"] };
  const members = ["1", "2", "3"].map((id) => ({ id }));
  const result = validateDraft("EXPENSE", edited, members, "1");
  assert.deepEqual(result.missingFields, []);
  assert.equal(result.payload.amount, 10);
  assert.deepEqual(previewSplit(1000n, 3), [334n, 333n, 333n]);
});

test("Chat launcher requires a valid household and stays out of onboarding", async (context) => {
  const anonymous = await (await client().request("/")).text();
  assert.doesNotMatch(anonymous, /chat-launcher/);
  const real = await signedInBrowser();
  const realPage = await (await real.request("/")).text();
  assert.match(realPage, /chat-launcher/);
  assert.match(realPage, /Mit KI erstellen/);
  assert.doesNotMatch(realPage, /test-api-token|auth0\|test-subject/);

  const demo = await signedInDemo();
  for (const path of ["/", "/household?householdId=foreign"]) {
    const page = await (await demo.request(path)).text();
    assert.match(page, /Wähle zuerst eine WG aus/);
    assert.doesNotMatch(page, /chat-launcher/);
  }
  assert.match(await (await demo.request(`/?${householdQuery}`)).text(), /chat-launcher/);
  isolateMemberships(context, apiToken, []);
  const onboarding = await (await real.request("/onboarding")).text();
  assert.doesNotMatch(onboarding, /chat-launcher/);
});

test("Real accounts without a household onboard and receive the creator's Admin role and original Join Code", async (context) => {
  const key = isolateMemberships(context, apiToken, []);
  const browser = await signedInBrowser();
  const start = backend.requests.length;
  assert.equal(redirectLocation(await browser.request("/")), "/onboarding");
  assert.equal(redirectLocation(await browser.request("/chores")), "/onboarding");
  assertApiRequests(start, apiToken, [membershipEndpoint, membershipEndpoint]);

  const onboarding = await browser.request("/onboarding");
  assert.equal(onboarding.status, 200);
  const html = await onboarding.text();
  assert.match(html, /Create Household/);
  assert.match(html, /Join Household/);
  assert.match(html, /name="displayName"[^>]*value="Test Roomie"/);
  assert.match(html, /name="email"[^>]*value="roomie@example.test"/);
  assert.doesNotMatch(html, /href="\/chores\b|Roomies Dashboard/);

  const fields = { name: "Test Household", address: "Wiesenweg 1", place: "Winterthur", ...profile };
  const membership = { householdId: "household-1", householdName: fields.name, memberId: "member-1", memberName: profile.displayName, role: "ADMIN" };
  mockBackendResponse(context, "POST /api/onboarding/households", (call) => {
    backend.memberships.set(key, [membership]);
    return [201, { membership, household: { joinCodeHash: "private-persisted-hash" }, joinCode: { code: initialCode, expiresAt: expiry } }];
  });
  const response = await submitPage(browser, "/onboarding?/create", { ...fields, role: "MEMBER", auth0UserId: "browser-value" });
  assert.equal(response.status, 200);
  const success = await response.text();
  assert.match(success, /Household created.*ADMIN/);
  assert.match(success, new RegExp(initialCode));
  assert.match(success, /Copy Code/);
  assert.match(success, /datetime="2026-12-31T12:00:00Z"/);
  assert.match(success, /href="\/\?householdId=household-1"/);
  assert.doesNotMatch(success, /private-persisted-hash|browser-value/);
  assert.deepEqual(backend.requests.findLast(({ method }) => method === "POST").body, fields);
  assert.match(await (await browser.request("/?householdId=household-1")).text(), /Hallo, New Roomie/);
  assert.doesNotMatch(await (await browser.request("/onboarding")).text(), new RegExp(initialCode));
});

test("joining distinguishes invalid or expired Join Codes and duplicate memberships", async (context) => {
  const key = isolateMemberships(context, secondApiToken, []);
  const browser = await signedInBrowser({ accessToken: secondApiToken });
  const membership = { householdId: "household-1", householdName: "Test Household", memberId: "member-2", memberName: profile.displayName, role: "MEMBER" };
  mockBackendResponse(context, "POST /api/onboarding/join", ({ body }) => {
    if (body.joinCode !== initialCode) return [404, {}];
    if (backend.memberships.get(key).length) return [409, {}];
    backend.memberships.set(key, [membership]);
    return [201, { membership }];
  });
  for (const code of ["invalid", "expired"]) {
    const result = await (await submit(browser, "/onboarding?/join", { ...profile, joinCode: code })).json();
    assert.equal(result.status, 404);
    assert.match(result.data, /invalid or expired/);
  }
  const invalidProfile = await (await submit(browser, "/onboarding?/join", { displayName: "", email: "invalid", joinCode: initialCode })).json();
  assert.equal(invalidProfile.status, 400);
  const success = await (await submitPage(browser, "/onboarding?/join", { ...profile, joinCode: initialCode })).text();
  assert.match(success, /You joined the household.*MEMBER/);
  assert.match(success, /href="\/\?householdId=household-1"/);
  assert.doesNotMatch(success, /Copy Code/);
  const duplicate = await (await submit(browser, "/onboarding?/join", { ...profile, joinCode: initialCode })).json();
  assert.equal(duplicate.status, 409);
  assert.match(duplicate.data, /already have a membership/);
});

test("Real household switching validates memberships and drops a stale cookie preference", async (context) => {
  const existing = backend.memberships.get(`Bearer ${apiToken}`)[0];
  const second = { householdId: "household-2", householdName: "Second Household", memberId: "member-21", memberName: "Second Profile", role: "MEMBER" };
  const key = isolateMemberships(context, apiToken, [existing, second]);
  const browser = await signedInBrowser();
  assert.match(await (await browser.request("/shopping")).text(), /id="active-household"/);
  assert.equal(browser.cookies.get("roomies-household"), "household-1");
  const switched = await (await browser.request("/shopping?householdId=household-2")).text();
  assert.match(switched, /\/members\?householdId=household-2/);
  assert.equal(browser.cookies.get("roomies-household"), "household-2");
  await browser.request("/shopping");
  assert.equal(backend.requests.at(-1).params.householdId, "household-2");

  backend.memberships.set(key, [existing]);
  const before = backend.requests.length;
  assert.equal((await browser.request("/shopping?householdId=household-2")).status, 403);
  assert.equal((await submit(browser, "/shopping?householdId=foreign&/createItem", { name: "Blocked" })).status, 403);
  assert.equal((await submit(browser, "/shopping?/createItem", { name: "Missing scope" })).status, 400);
  assertApiRequests(before, apiToken, [membershipEndpoint, membershipEndpoint, membershipEndpoint]);
  const fallback = await (await browser.request("/shopping")).text();
  assert.match(fallback, /Test milk/);
  assert.doesNotMatch(fallback, /id="active-household"/);
  assert.equal(browser.cookies.get("roomies-household"), "household-1");
});

test("membership API failures fail closed without creating a false onboarding state", async () => {
  const browser = await signedInBrowser();
  for (const [status, message] of [[401, /Log out and sign in again/], [403, /You do not have permission/], [503, /Could not load your household memberships/]]) {
    backend.failures.set(membershipEndpoint, status);
    const start = backend.requests.length;
    try {
      const response = await browser.request("/chores");
      assert.equal(response.status, status);
      assert.match(await response.text(), message);
      assertApiRequests(start, apiToken, [membershipEndpoint]);
    } finally {
      backend.failures.delete(membershipEndpoint);
    }
  }
});

test("Real personal reads, completion, payment and expense recording use the verified member ID", async () => {
  const browser = await signedInBrowser();
  const actingQuery = `${householdQuery}&actingMemberId=member-2`;
  const dashboard = await (await browser.request(`/?${householdQuery}&memberId=member-2`)).text();
  assert.match(dashboard, /Hallo, Test Member/);
  assert.match(dashboard, /Sweep the kitchen/);
  assert.doesNotMatch(dashboard, /Mitglied \(Entwicklungsmodus\)/);
  assert.equal(backend.requests.findLast(({ path }) => path === "/api/expense-shares").params.memberId, "member-1");
  const finances = await (await browser.request(`/finances?${actingQuery}`)).text();
  assert.doesNotMatch(finances, /name="createdByMemberId"|id="acting-member"/);
  assert.match(finances, /Confirm Payment/i);

  for (const [path, fields, method, endpoint, expected] of [
    [`/chores?${actingQuery}&/completeChore`, { choreId: "chore-2", memberId: "member-2" }, "PUT", "/api/chores/chore-2/complete", { memberId: "member-1" }],
    [`/finances?${actingQuery}&/confirmPayment`, { expenseId: "expense-1", shareId: "share-1", memberId: "member-2" }, "PUT", "/api/expense-shares/share-1/pay", { memberId: "member-1" }],
    [`/finances?${actingQuery}&/createExpense`, { title: "Coffee", amount: "12.50", date: "2026-11-29", createdByMemberId: "member-2", memberIds: "member-2" }, "POST", "/api/expenses", "member-1"],
  ]) {
    assert.equal((await (await submit(browser, path, fields)).json()).type, "success");
    const request = backend.requests.findLast((request) => request.method === method && request.path === endpoint);
    assert.equal(request.authorization, `Bearer ${apiToken}`);
    assert.deepEqual(endpoint.endsWith("/complete") ? request.params : method === "POST" ? request.body.createdByMemberId : request.body, expected);
  }

  const normalMember = await signedInBrowser({ accessToken: secondApiToken });
  const before = backend.requests.length;
  const forgedIdentity = `${householdQuery}&actingMemberId=member-1`;
  for (const [path, fields] of [
    [`/chores?${forgedIdentity}&/completeChore`, { choreId: "chore-2" }],
    [`/finances?${forgedIdentity}&/confirmPayment`, { expenseId: "expense-1", shareId: "share-1" }],
  ]) assert.equal((await (await submit(normalMember, path, fields)).json()).status, 403);
  assert.ok(backend.requests.slice(before).every(({ method }) => method === "GET"));

  const allowed = [
    [`/chores?${householdQuery}&/createChore`, { title: "One time", points: "3", deadline: "2026-12-01" }, "/api/chores"],
    [`/chores?${householdQuery}&/createChore`, [["title", "Weekly"], ["points", "10"], ["recurrence", "weekly"], ["weekday", "SUNDAY"], ["memberIds", "member-1"], ["memberIds", "member-2"]], "/api/chore-rotations"],
    [`/chores?${householdQuery}&/assignChore`, { choreId: "chore-1", memberId: "member-1" }, "/api/chores/chore-1/assign"],
    [`/shopping?${householdQuery}&/createItem`, { name: "Coffee", points: "5" }, "/api/shopping-items"],
    [`/shopping?${householdQuery}&/buyItem`, { itemId: "item-1" }, "/api/shopping-items/item-1/buy"],
  ];
  for (const [path, fields, endpoint] of allowed) {
    assert.equal((await (await submit(normalMember, path, fields)).json()).type, "success");
    const call = backend.requests.at(-1);
    assert.equal(call.path, endpoint);
    assert.equal(call.authorization, `Bearer ${secondApiToken}`);
  }
});

test("admins can deactivate eligible members and their historical expense data remains visible", async (context) => {
  const rows = [
    { id: "member-1", name: "Test Member", role: "ADMIN" },
    { id: "member-2", name: "Second Member", role: "MEMBER" },
    { id: "member-3", name: "Previous Member", role: "MEMBER", status: "INACTIVE" },
    { id: "member-4", name: "Other Admin", role: "ADMIN", status: "ACTIVE" },
  ].map((member) => ({ ...member, householdId: "household-1", email: `${member.id}@example.test` }));
  mockBackendResponse(context, "GET /api/members", () => [200, rows]);
  mockBackendResponse(context, "PUT /api/members/member-2/deactivate", () => {
    rows[1].status = "INACTIVE";
    return [204, null];
  });
  const [admin, member] = await Promise.all([signedInBrowser(), signedInBrowser({ accessToken: secondApiToken })]);
  const path = `/members?${householdQuery}`;
  const html = await (await admin.request(path)).text();
  assert.match(html, /Deactivate Second Member/);
  assert.match(html, /Historical records and unpaid expense shares will be kept/);
  assert.match(html, /Previous Member.*INACTIVE/);
  assert.doesNotMatch(html, /Add a member|Deactivate Test Member|Deactivate Other Admin|Deactivate Previous Member/);
  assert.doesNotMatch(await (await member.request(path)).text(), /Confirm deactivation|Regenerate Join Code/);

  const action = `${path}&/deactivateMember`;
  for (const [browser, id, status] of [[member, "member-2", 403], [admin, "member-1", 403],
    [admin, "member-4", 403], [admin, "member-3", 409], [admin, "foreign-member", 404]]) {
    const before = backend.requests.length;
    const result = await (await submit(browser, action, { memberId: id, role: "ADMIN" })).json();
    assert.equal(result.status, status);
    assert.ok(backend.requests.slice(before).every(({ method }) => method === "GET"));
  }
  for (const [status, message] of [[403, /permission/], [404, /no longer available/], [409, /already inactive/]]) {
    backend.failures.set("PUT /api/members/member-2/deactivate", status);
    try {
      const result = await (await submit(admin, action, { memberId: "member-2" })).json();
      assert.equal(result.status, status);
      assert.match(result.data, message);
    } finally {
      backend.failures.delete("PUT /api/members/member-2/deactivate");
    }
  }
  const before = backend.requests.length;
  const updated = await (await submit(admin, action, { memberId: "member-2" })).json();
  assert.match(updated.data, /Member deactivated/);
  assertApiRequests(before, apiToken, [membershipEndpoint, "GET /api/members", "PUT /api/members/member-2/deactivate"]);
  const refreshed = await (await admin.request(path)).text();
  assert.match(refreshed, /Second Member.*INACTIVE/);
  assert.doesNotMatch(refreshed, /Deactivate Second Member/);

  const finances = await (await admin.request(`/finances?${householdQuery}`)).text();
  assert.match(finances, /Shared groceries/);
  assert.match(finances, /Recorded by Second Member/);
  assert.doesNotMatch(finances, /name="memberIds" value="member-2"/);

  const chores = await (await admin.request(`/chores?${householdQuery}`)).text();
  assert.doesNotMatch(chores, /<option value="member-2"|name="memberIds" value="member-2"/);
  const rejectedAssignment = await (await submit(admin, `/chores?${householdQuery}&/assignChore`, { choreId: "chore-1", memberId: "member-2" })).json();
  assert.equal(rejectedAssignment.status, 400);
  const rejectedExpense = await (await submit(admin, `/finances?${householdQuery}&/createExpense`,
    { title: "Coffee", amount: "10", date: "2026-11-29", memberIds: "member-2" })).json();
  assert.equal(rejectedExpense.status, 400);
});

test("join code rotation is admin-only and reveals the new code only in action feedback", async (context) => {
  const endpoint = "/api/onboarding/households/household-1/join-code/rotate";
  const code = "new-private-join-code";
  mockBackendResponse(context, `POST ${endpoint}`, () => [200, { code, expiresAt: expiry }]);
  mockBackendResponse(context, "GET /api/households/household-1", () => [200, {
    id: "household-1", name: "Test Household", address: "Street 1", place: "Winterthur", joinCodeHash: "private-hash",
  }]);
  const [admin, member] = await Promise.all([signedInBrowser(), signedInBrowser({ accessToken: secondApiToken })]);
  const path = `/household?${householdQuery}`;
  const adminView = await (await admin.request(path)).text();
  assert.match(adminView, /Regenerate Join Code/);
  assert.match(adminView, /Your role.*ADMIN/);
  assert.doesNotMatch(adminView, /private-hash|new-private-join-code/);
  const memberView = await (await member.request(path)).text();
  assert.match(memberView, /Your role.*MEMBER/);
  assert.doesNotMatch(memberView, /Regenerate Join Code/);
  const before = backend.requests.length;
  const denied = await (await submit(member, `${path}&/rotateJoinCode`, { role: "ADMIN" })).json();
  assert.equal(denied.status, 403);
  assertApiRequests(before, secondApiToken, [membershipEndpoint]);

  const rotated = await (await submitPage(admin, `${path}&/rotateJoinCode`, {})).text();
  assert.match(rotated, /The previous code is now invalid/);
  assert.match(rotated, new RegExp(code));
  assert.match(rotated, /Copy Code/);
  assert.doesNotMatch(rotated, /private-hash/);
  const call = backend.requests.findLast(({ method, path }) => method === "POST" && path === endpoint);
  assert.equal(call.authorization, `Bearer ${apiToken}`);
  assert.equal(call.body, null);
  assert.doesNotMatch(await (await admin.request(path)).text(), new RegExp(code));
});

test("Demo retains manual member selection and blocks Real-only actions", async () => {
  const browser = await signedInDemo();
  const start = backend.requests.length;
  const demoStart = demoBackend.requests.length;
  for (const [path, expected, absent] of [
    [`/members?${householdQuery}`, /Add a member/, /Confirm deactivation/],
    [`/household?${householdQuery}`, /Add a household/, /Regenerate Join Code/],
    [`/chores?${householdQuery}`, /id="acting-member"/, /id="active-household"/],
    [`/finances?${householdQuery}`, /name="createdByMemberId"/, /id="active-household"/],
  ]) {
    const html = await (await browser.request(path)).text();
    assert.match(html, expected);
    assert.doesNotMatch(html, absent);
  }
  assert.equal((await browser.request("/onboarding")).status, 403);
  assert.equal((await submit(browser, "/onboarding?/join", { ...profile, joinCode: initialCode })).status, 403);
  assert.equal((await (await submit(browser, `/members?${householdQuery}&/deactivateMember`, { memberId: "member-2" })).json()).status, 403);
  assert.equal((await (await submit(browser, `/household?${householdQuery}&/rotateJoinCode`, {})).json()).status, 403);
  assert.ok(demoBackend.requests.slice(demoStart).every(({ method, path }) => method === "GET" && !path.startsWith("/api/onboarding")));
  assert.equal(backend.requests.length, start);
});

const scorePath = "/api/roomie-scores";
const scoreEndpoint = `GET ${scorePath}`;
const breakdownPath = `${scorePath}/breakdown`;
const breakdownEndpoint = `GET ${breakdownPath}`;
const roomieScorePage = `/roomie-score?${householdQuery}`;
const shoppingPage = `/shopping?${householdQuery}`;

function scoreRow(month, overrides = {}) {
  return {
    memberId: "member-1", memberName: "Test Member", householdId: "household-1", month,
    chorePoints: 15, shoppingPoints: 6, reliabilityPoints: 4, totalScore: 25, rank: 1, monthlyWinner: true,
    ...overrides,
  };
}

function extractSection(html, heading) {
  return html.match(new RegExp(`<section[^>]*aria-labelledby="${heading}"[^>]*>[\\s\\S]*?</section>`))?.[0] ?? "";
}

test("the Roomie Score page renders personal bookings for the verified Real member or selected Demo member", async (context) => {
  context.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-11-30T23:30:00Z") });
  const reply = ({ params }) => [200, [
    scoreRow(params.month, { memberId: "member-2", memberName: "Second Member", chorePoints: 5, shoppingPoints: 3, reliabilityPoints: 1, totalScore: 9, rank: 2, monthlyWinner: false }),
    scoreRow(params.month),
    scoreRow(params.month, { householdId: "foreign", totalScore: 300 }),
  ]];
  mockBackendResponse(context, scoreEndpoint, reply);
  mockBackendResponse(context, scoreEndpoint, reply, demoBackend);
  const entry = (id, title, category, reason, points, time) => ({
    id, title, category, reason, points, occurredAt: `2026-12-02T${time}:00`,
  });
  const entries = [
    entry("payment:1", "Internet", "RELIABILITY", "PAYMENT_ON_TIME", 3, "18:30"),
    entry("shopping:1", "Hafermilch", "SHOPPING", "SHOPPING_BOUGHT", 5, "17:30"),
    entry("shopping:2", "Brot", "SHOPPING", "SHOPPING_BOUGHT", 1, "17:15"),
    entry("chore:1:completed", "Küche putzen", "CHORE", "CHORE_COMPLETED", 15, "12:30"),
    entry("chore:1:on-time", "Küche putzen", "RELIABILITY", "CHORE_ON_TIME", 1, "12:30"),
  ];
  mockBackendResponse(context, breakdownEndpoint, ({ params }) => [200, {
    ...scoreRow(params.month), entries,
  }]);
  mockBackendResponse(context, breakdownEndpoint, ({ params }) => [200, {
    ...scoreRow(params.month, { memberId: params.memberId, chorePoints: 5, shoppingPoints: 3, reliabilityPoints: 1, totalScore: 9 }),
    entries: [entry("demo-chore:1", "Demo-Aufgabe", "CHORE", "CHORE_COMPLETED", 5, "12:30")],
  }], demoBackend);
  const real = await signedInBrowser();
  const demo = await signedInDemo({ accessToken: secondApiToken });

  const dashboard = `/?${householdQuery}&memberId=member-2`;
  const home = await (await real.request(dashboard)).text();
  assert.match(home, /\/roomie-score\?householdId=household-1[^"]*"[^>]*>Zum Roomie Score/);
  assert.match(home, /Sweep the kitchen/);
  const overview = extractSection(home, "roomie-score");
  assert.match(overview, /datetime="2026-12"/);
  assert.match(overview, />25<\/strong>/);
  assert.match(overview, /Rang 1/);
  assert.match(home.replace(/<!--[\s\S]*?-->/g, ""), /<\/header>\s*<div[^>]*>\s*<section[^>]*aria-labelledby="roomie-score"/);
  assert.doesNotMatch(home, /id="roomie-leaderboard"|id="score-breakdown"/);
  const realPage = await (await real.request(`${roomieScorePage}&memberId=member-2`)).text();
  const realScore = extractSection(realPage, "roomie-score");
  assert.match(realPage, /type="month"[^>]*value="2026-12"/);
  assert.match(realScore, /Gesamtpunkte/);
  assert.match(realScore, />25<\/strong>/);
  assert.match(realScore, /score-donut-filled/);
  assert.match(realScore, /--chore-share:\s*60%/);
  assert.match(realScore, /--shopping-share:\s*24%/);
  for (const [label, value] of [["Chore Points", 15], ["Shopping Points", 6], ["Reliability Points", 4]]) {
    assert.match(realScore, new RegExp(`${label}</dt>\\s*<dd[^>]*>${value}</dd>`));
  }
  assert.doesNotMatch(realScore, />9<\/strong>|>300<\/strong>/);
  const realBookings = extractSection(realPage, "score-breakdown").replace(/<!--[\s\S]*?-->/g, "");
  assert.match(realBookings, /25 Punkte in diesem Monat/);
  assert.match(realBookings, /Internet[\s\S]*02\.12\.2026 · 18:30[\s\S]*Ausgabenanteil fristgerecht bezahlt[\s\S]*\+3/);
  assert.match(realBookings, /Hafermilch[\s\S]*Artikel gekauft[\s\S]*\+5/);
  assert.match(realBookings, /Küche putzen[\s\S]*Chore erledigt[\s\S]*\+15[\s\S]*Küche putzen[\s\S]*Chore fristgerecht erledigt[\s\S]*\+1/);
  assert.ok(realPage.indexOf(realScore) < realPage.indexOf('aria-labelledby="roomie-leaderboard"')
    && realPage.indexOf('aria-labelledby="roomie-leaderboard"') < realPage.indexOf('aria-labelledby="score-breakdown"'));
  assert.deepEqual(backend.requests.findLast(({ path }) => path === scorePath).params, { householdId: "household-1", month: "2026-12" });
  assert.deepEqual(backend.requests.findLast(({ path }) => path === breakdownPath).params, { householdId: "household-1", month: "2026-12" });
  assert.doesNotMatch(realPage, /test-api-token|test-client-secret/);

  const demoHome = await (await demo.request(dashboard)).text();
  assert.match(demoHome, /\/roomie-score\?householdId=household-1&amp;memberId=member-2/);
  assert.match(extractSection(demoHome, "roomie-score"), />9<\/strong>/);
  const demoPage = await (await demo.request(`${roomieScorePage}&memberId=member-2`)).text();
  const demoScore = extractSection(demoPage, "roomie-score");
  assert.match(demoScore, />9<\/strong>/);
  assert.match(demoScore, /Rang 2/);
  assert.doesNotMatch(demoScore, />25<\/strong>/);
  assert.match(extractSection(demoPage, "score-breakdown"), /Demo-Aufgabe/);
  const demoRequest = demoBackend.requests.findLast(({ path }) => path === breakdownPath);
  assert.equal(demoRequest.authorization, `Bearer ${secondApiToken}`);
  assert.deepEqual(demoRequest.params, { householdId: "household-1", month: "2026-12", memberId: "member-2" });
  const start = demoBackend.requests.length;
  for (const [query, message] of [["", /Wähle ein Mitglied/], ["&memberId=foreign", /gehört nicht zum ausgewählten Haushalt/]]) {
    const unselected = await (await demo.request(roomieScorePage + query)).text();
    assert.match(extractSection(unselected, "roomie-score"), message);
    assert.doesNotMatch(unselected, /class="score-donut|Demo-Aufgabe/);
  }
  assert.ok(demoBackend.requests.slice(start).every(({ path }) => path !== breakdownPath));
  const members = await (await real.request("/members")).text();
  assert.match(members, /Deactivate Second Member/);
  assert.doesNotMatch(members, /id="roomie-leaderboard"/);
});

test("leaderboard honors tied winners, keeps historical members and scopes each month to the selected household", async (context) => {
  context.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-11-30T23:30:00Z") });
  const previous = "2026-10";
  const extra = { householdId: "household-2", householdName: "Second Household", memberId: "second-roomie", memberName: "Second Roomie", role: "MEMBER" };
  isolateMemberships(context, apiToken, [...backend.memberships.get(`Bearer ${apiToken}`), extra]);
  mockBackendResponse(context, scoreEndpoint, ({ params: { month, householdId } }) => {
    if (householdId === "household-2") return [200, [
      scoreRow(month, { householdId, memberId: extra.memberId, memberName: extra.memberName }),
      scoreRow(month, { memberName: "Wrong Household" }),
    ]];
    if (month === previous) return [200, [
      scoreRow(month),
      scoreRow(month, { memberId: "former-member", memberName: "Former Roomie" }),
      scoreRow(month, { memberId: "member-2", memberName: "Second Member", rank: 3, totalScore: 10, chorePoints: 5, shoppingPoints: 4, reliabilityPoints: 1, monthlyWinner: false }),
      scoreRow("2026-05", { memberId: "wrong-month", memberName: "Wrong Month" }),
    ]];
    if (month === "2026-12") return [200, [scoreRow(month, { chorePoints: 0, shoppingPoints: 0, reliabilityPoints: 0, totalScore: 0 })]];
    return [200, []];
  });
  const browser = await signedInBrowser();
  const path = roomieScorePage;
  const current = extractSection(await (await browser.request(path)).text(), "roomie-leaderboard");
  assert.match(current, /Diesen Monat wurden noch keine Punkte gesammelt/);
  assert.doesNotMatch(current, /Monthly Winner/);
  const personal = extractSection(await (await browser.request(path)).text(), "roomie-score");
  assert.match(personal, />0<\/strong>/);
  assert.doesNotMatch(personal, /score-donut-filled/);
  assert.deepEqual(backend.requests.findLast(({ path }) => path === breakdownPath).params, {
    householdId: "household-1", month: "2026-11",
  });

  const historyPage = await (await browser.request(`${path}&month=${previous}`)).text();
  const history = extractSection(historyPage, "roomie-leaderboard");
  assert.match(historyPage, /type="month"[^>]*value="2026-10"/);
  assert.match(historyPage, /name="householdId" value="household-1"/);
  assert.match(history, /Former Roomie/);
  assert.match(history, /<td>3<\/td>\s*<th scope="row"[^>]*>\s*Second Member/);
  assert.match(history, /<tr class="[^"]*\bown-score\b[^"]*">\s*<td>1<\/td>\s*<th scope="row"[^>]*>\s*Test Member/);
  assert.equal(history.match(/Monthly Winner/g)?.length, 2);
  const bars = [...history.matchAll(/<div class="score-bar[^>]*>([\s\S]*?)<\/div>/g)];
  assert.deepEqual(bars.map(([, bar]) => [...bar.matchAll(/width:\s*(\d+)%/g)].map(([, width]) => Number(width))),
    [[60, 24, 16], [60, 24, 16], [20, 16, 4]]);
  assert.doesNotMatch(history, /Wrong Month/);
  assert.match(historyPage, /\/roomie-score\?householdId=household-1[^>]*>Aktueller Monat/);

  const other = extractSection(await (await browser.request(`/roomie-score?householdId=household-2&month=${previous}`)).text(), "roomie-leaderboard");
  assert.match(other, /Second Roomie/);
  assert.doesNotMatch(other, /Former Roomie|Wrong Household/);
  assert.deepEqual(backend.requests.findLast(({ path }) => path === scorePath).params, { householdId: "household-2", month: previous });
  assert.match(await (await browser.request(`${path}&month=2026-09`)).text(), /Für diesen Monat gibt es noch keine Rangliste/);

  const start = backend.requests.length;
  for (const invalid of ["2026-13", "2027-01", "foo"]) {
    assert.match(await (await browser.request(`${path}&month=${invalid}`)).text(), /Wähle einen gültigen Monat/);
  }
  assert.ok(backend.requests.slice(start).every(({ path }) => path !== scorePath && path !== breakdownPath));
});

test("empty bookings, mismatched responses and score endpoint failures are handled independently", async (context) => {
  const browser = await signedInBrowser();
  const page = await (await browser.request(roomieScorePage)).text();
  assert.match(extractSection(page, "score-breakdown"), /keine Punktebuchungen/);
  backend.failures.set(scoreEndpoint, 503);
  context.after(() => backend.failures.delete(scoreEndpoint));
  const unavailable = await (await browser.request(roomieScorePage)).text();
  assert.match(extractSection(unavailable, "roomie-leaderboard"), /Die Rangliste konnte nicht geladen werden/);
  assert.match(extractSection(unavailable, "roomie-score"), />0<\/strong>/);
  assert.match(extractSection(unavailable, "score-breakdown"), /keine Punktebuchungen/);
  const dashboardUnavailable = await (await browser.request("/")).text();
  assert.match(extractSection(dashboardUnavailable, "roomie-score"), /Dein Roomie Score konnte nicht geladen werden/);
  assert.match(dashboardUnavailable, /Sweep the kitchen/);
  backend.failures.delete(scoreEndpoint);
  mockBackendResponse(context, scoreEndpoint, ({ params }) => [200, [scoreRow(params.month)]]);
  mockBackendResponse(context, breakdownEndpoint, ({ params }) => [200, {
    ...scoreRow(params.month, { memberId: "member-2" }), entries: [{ title: "Foreign booking" }],
  }]);
  const mismatched = await (await browser.request(roomieScorePage)).text();
  assert.match(extractSection(mismatched, "score-breakdown"), /Die Punkteabrechnung konnte nicht geladen werden/);
  assert.match(extractSection(mismatched, "roomie-score"), />25<\/strong>/);
  assert.doesNotMatch(mismatched, /Foreign booking/);
  const home = await (await browser.request("/")).text();
  for (const content of [/Sweep the kitchen/, /Test milk/, /Shared groceries/]) assert.match(home, content);
});

function pointsOptions(html, id) {
  const select = html.match(new RegExp(`<select[^>]*id="${id}"[\\s\\S]*?</select>`))?.[0];
  assert.ok(select);
  return [...select.matchAll(/<option value="(\d+)"/g)].map(([, value]) => Number(value));
}

test("configured Chore and Shopping points are offered and invalid values preserve the other fields", async () => {
  const browser = await signedInBrowser();
  const chores = await (await browser.request("/chores")).text();
  const shopping = await (await browser.request(shoppingPage)).text();
  assert.deepEqual(pointsOptions(chores, "chore-points"), [1, 3, 5, 10, 15]);
  assert.deepEqual(pointsOptions(shopping, "item-points"), [1, 2, 3, 4, 5]);
  assert.match(shopping, /<option value="1" selected="">1<\/option>/);
  for (const [path, fields, error] of [
    [`/chores?${householdQuery}&/createChore`, { title: "Chore retains title", deadline: "2026-12-01", points: "2" }, /Choose 1, 3, 5, 10 or 15 Chore Points/],
    [`/chores?${householdQuery}&/createChore`, { title: "Chore retains title", recurrence: "weekly", points: "3.5" }, /Choose 1, 3, 5, 10 or 15 Chore Points/],
    [`${shoppingPage}&/createItem`, { name: "Shopping retains name", quantity: "2 bags", notes: "From the store", points: "6" }, /Choose 1 to 5 Shopping Points/],
    [`${shoppingPage}&/createItem`, { name: "Shopping retains name", points: "1e0" }, /Choose 1 to 5 Shopping Points/],
  ]) {
    const start = backend.requests.length;
    const result = await (await submit(browser, path, fields)).json();
    assert.equal(result.status, 400);
    assert.match(result.data, error);
    assert.match(result.data, /retains/);
    assertApiRequests(start, apiToken, [membershipEndpoint]);
  }
  const added = await (await submit(browser, `${shoppingPage}&/createItem`, { name: "Rice", points: "4" })).json();
  assert.equal(added.type, "success");
  const post = backend.requests.at(-1);
  assert.deepEqual(post.body, { name: "Rice", householdId: "household-1", points: 4 });
});

test("purchases ignore client buyer IDs in Real and verify household buyers in Demo", async (context) => {
  const real = await signedInBrowser();
  const demo = await signedInDemo({ accessToken: secondApiToken });
  const path = `${shoppingPage}&/buyItem`;
  const endpoint = "PUT /api/shopping-items/item-1/buy";
  assert.doesNotMatch(await (await real.request(shoppingPage)).text(), /name="memberId"/);
  assert.match(await (await demo.request(shoppingPage)).text(), /name="memberId"/);
  const realStart = backend.requests.length;
  assert.equal((await (await submit(real, path, { itemId: "item-1", memberId: "member-2" })).json()).type, "success");
  assertApiRequests(realStart, apiToken, [membershipEndpoint, "GET /api/shopping-items/item-1", endpoint]);
  assert.deepEqual(backend.requests.at(-1).body, {});

  mockBackendResponse(context, "GET /api/members", () => [200, [
    { id: "member-2", name: "Buyer Roomie", householdId: "household-1" },
    { id: "foreign", name: "Foreign Roomie", householdId: "foreign-household" },
  ]], demoBackend);
  const demoStart = demoBackend.requests.length;
  const rejected = await (await submit(demo, path, { itemId: "item-1", memberId: "foreign" })).json();
  assert.equal(rejected.status, 400);
  assert.match(rejected.data, /buyer from the selected household/);
  assertApiRequests(demoStart, secondApiToken, ["GET /api/shopping-items/item-1", "GET /api/members"], demoBackend);
  assert.equal((await (await submit(demo, path, { itemId: "item-1", memberId: "member-2" })).json()).type, "success");
  assert.deepEqual(demoBackend.requests.at(-1).body, { memberId: "member-2" });

  const boughtMilk = { id: "item-1", name: "Bought milk", householdId: "household-1", status: "BOUGHT", points: 4,
    boughtByMemberId: "member-2", boughtAt: "2026-11-25T18:00:00" };
  mockBackendResponse(context, "GET /api/shopping-items/paged", () => [200, {
    content: [boughtMilk, { id: "old-item", name: "Old item", householdId: "household-1", status: "BOUGHT" }],
    number: 0, totalPages: 1,
  }], demoBackend);
  mockBackendResponse(context, "GET /api/shopping-items/item-1", () => [200, boughtMilk], demoBackend);
  const bought = await (await demo.request(`${shoppingPage}&status=BOUGHT`)).text();
  assert.match(bought, /4 Shopping Points earned/);
  assert.match(bought, /Bought by Buyer Roomie/);
  assert.match(bought, /Buyer not recorded/);
  const retryStart = demoBackend.requests.length;
  const retry = await (await submit(demo, path, { itemId: "item-1", memberId: "member-2" })).json();
  assert.equal(retry.status, 409);
  assertApiRequests(retryStart, secondApiToken, ["GET /api/shopping-items/item-1"], demoBackend);
});

test("all main headings have a labelled native info dialog with a close control", async () => {
  const guest = client();
  const real = await signedInBrowser();
  for (const [browser, path, title] of [
    [guest, "/", "Welcome to Roomies"], [guest, "/demo/unlock", "Roomies Demo"], [real, "/", "Dashboard"],
    [real, "/chores", "Chores"], [real, "/shopping", "Shopping List"], [real, "/finances", "Finances"],
    [real, "/members", "Members"], [real, "/household", "Household"], [real, "/onboarding", "Household Onboarding"],
    [real, "/roomie-score", "Roomie Score"], [real, "/weather", "Weather"],
  ]) {
    const html = await (await browser.request(path)).text();
    const markup = html.replace(/<!--[\s\S]*?-->/g, "");
    const labelled = markup.match(new RegExp(`</h1>\\s*<button[^>]*aria-label="About ${title}"[^>]*aria-controls="([^"]+)"`));
    assert.ok(labelled, path);
    const [, id] = labelled;
    const dialog = html.match(/<dialog[\s\S]*?<\/dialog>/)?.[0];
    assert.ok(dialog, path);
    assert.ok(dialog.includes(`id="${id}"`), path);
    assert.ok(dialog.includes(`aria-labelledby="${id}-title"`), path);
    assert.ok(dialog.includes(`aria-describedby="${id}-description"`), path);
    assert.match(dialog, /<form method="dialog"[^>]*>[\s\S]*>Close<\/button>/, path);
  }
});
