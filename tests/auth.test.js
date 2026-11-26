import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { exportJWK, generateKeyPair, jwtDecrypt, SignJWT } from "jose";
import { calculatePKCECodeChallenge } from "openid-client";

const origin = "https://roomies.test";
const issuer = "https://auth0.roomies.test/";
const clientId = "test-client";
const clientSecret = "test-client-secret";
const apiToken = "test-api-token";
const audience = "https://api.roomies.test";
const pendingCodes = new Map();
let discoveryAvailable = true;
let backendRequests = 0;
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
  const apiUrl = await listen((request, response) => {
    backendRequests++;
    if (request.method === "POST" && request.url === "/api/households") {
      response.writeHead(201, { "content-type": "application/json" }).end(JSON.stringify({ id: "test-household" }));
    } else {
      response.writeHead(200, { "content-type": "application/json" }).end("[]");
    }
  });

  Object.assign(process.env, {
    API_BASE_URL: apiUrl,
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
      .setSubject("auth0|test-subject").setIssuer(issuer).setAudience(clientId)
      .setIssuedAt().setExpirationTime("1h").sign(privateKey);
    return Response.json({ access_token: apiToken, token_type: "Bearer", expires_in: grant.expiresIn, id_token: idToken });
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

async function start(browser, path = "/login") {
  const response = await browser.request(path);
  const url = new URL(redirectLocation(response));
  assert.equal(url.href.split("?")[0], `${issuer}authorize`);
  assert.ok(response.headers.getSetCookie().some((cookie) =>
    /^__Host-roomies-transaction=.*; Path=\/;.*HttpOnly; Secure; SameSite=Lax/i.test(cookie)));
  return url.searchParams;
}

function prepareCode(params, { nonce = params.get("nonce"), expiresIn = 300 } = {}) {
  const code = randomBytes(16).toString("hex");
  pendingCodes.set(code, { challenge: params.get("code_challenge"), nonce, expiresIn });
  return `/auth/callback?${new URLSearchParams({ state: params.get("state"), code })}`;
}

test("anonymous entry is public, protected pages and actions are guarded", async () => {
  const browser = client();
  const startCount = backendRequests;
  const page = await browser.request("/?householdId=hidden");
  const html = await page.text();
  assert.match(html, /Willkommen bei Roomies/);
  assert.match(html, /href="\/login"/);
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
  assert.equal(backendRequests, startCount);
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
  const signup = await start(browser, "/signup");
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
  assert.equal(browser.cookies.has("__Host-roomies-transaction"), false);

  const home = await (await browser.request("/")).text();
  assert.match(home, /Test Roomie/);
  assert.match(home, /Roomies Dashboard/);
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
});
