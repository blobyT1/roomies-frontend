import * as oidc from "openid-client";
import { redirect } from "@sveltejs/kit";
import { getAuthSettings } from "./auth-config.js";
import { clearSession, consumeTransaction, writeSession, writeTransaction } from "./auth-cookies.js";
import { isEnvironment } from "./environments.js";
import { clearHouseholdPreference } from "./household-context.js";

let provider;

function getProvider(settings) {
  provider ??= oidc.discovery(
    settings.issuer,
    settings.clientId,
    { id_token_signed_response_alg: "RS256" },
    oidc.ClientSecretPost(settings.clientSecret),
    { timeout: 10, execute: [oidc.enableNonRepudiationChecks] },
  ).catch((error) => {
    provider = undefined;
    throw error;
  });
  return provider;
}

export function authRedirect(location) {
  return new Response(null, {
    status: 303,
    headers: { location: String(location), "cache-control": "no-store", "referrer-policy": "no-referrer" },
  });
}

async function loginLocation(event, settings, environment, signup = false) {
  if (!settings || event.url.origin !== settings.redirectUri.origin) return "/?auth=configuration";
  if (event.locals.session) return "/";

  try {
    const client = await getProvider(settings);
    const transaction = {
      environment,
      verifier: oidc.randomPKCECodeVerifier(),
      state: oidc.randomState(),
      nonce: oidc.randomNonce(),
    };
    const url = oidc.buildAuthorizationUrl(client, {
      redirect_uri: settings.redirectUri.href,
      response_mode: "query",
      scope: "openid profile email",
      audience: settings.audience,
      code_challenge: await oidc.calculatePKCECodeChallenge(transaction.verifier),
      code_challenge_method: "S256",
      state: transaction.state,
      nonce: transaction.nonce,
      ...(signup && { screen_hint: "signup", prompt: "login" }),
    });
    await writeTransaction(event, settings, transaction);
    return url.href;
  } catch {
    return "/?auth=unavailable";
  }
}

export async function startLogin(event, signup = false) {
  return authRedirect(await loginLocation(event, getAuthSettings(), "REAL", signup));
}

// Only the password-verified Demo form action may start this transaction.
export async function startDemoLogin(event) {
  const settings = getAuthSettings();
  const location = await loginLocation(event, settings, "DEMO");
  redirect(303, location, { external: settings ? [settings.issuer.origin] : [] });
}

export async function finishLogin(event) {
  const settings = getAuthSettings();
  const transaction = await consumeTransaction(event, settings);
  if (!settings || event.url.origin !== settings.redirectUri.origin) return authRedirect("/?auth=configuration");

  const params = event.url.searchParams;
  const states = params.getAll("state");
  if (!isEnvironment(transaction?.environment) || states.length !== 1 || states[0] !== transaction.state) {
    return authRedirect("/?auth=invalid-callback");
  }
  if (params.has("error")) {
    return authRedirect(params.get("error") === "access_denied" ? "/?auth=cancelled" : "/?auth=unavailable");
  }
  if (!params.get("code")) return authRedirect("/?auth=missing-code");

  try {
    const client = await getProvider(settings);
    const tokens = await oidc.authorizationCodeGrant(client, event.url, {
      pkceCodeVerifier: transaction.verifier,
      expectedState: transaction.state,
      expectedNonce: transaction.nonce,
      idTokenExpected: true,
    });
    await writeSession(event, settings, tokens, transaction.environment);
    return authRedirect("/");
  } catch {
    return authRedirect("/?auth=exchange-failed");
  }
}

export async function logout(event) {
  const settings = getAuthSettings();
  const origin = settings?.redirectUri.origin ?? event.url.origin;
  if (event.url.origin !== origin || event.request.headers.get("origin") !== origin) {
    return new Response("Forbidden", { status: 403, headers: { "cache-control": "no-store" } });
  }

  const logoutHint = event.locals.session?.logoutHint;
  clearSession(event);
  clearHouseholdPreference(event);
  if (!settings) return authRedirect("/?auth=logout-failed");

  if (logoutHint) {
    try {
      const client = await getProvider(settings);
      if (client.serverMetadata().end_session_endpoint) {
        return authRedirect(oidc.buildEndSessionUrl(client, {
          client_id: settings.clientId,
          logout_hint: logoutHint,
          post_logout_redirect_uri: settings.postLogoutUri,
        }));
      }
    } catch {
      // Auth0's alternative logout works without a discovery request.
    }
  }

  const url = new URL("/v2/logout", settings.issuer);
  url.searchParams.set("client_id", settings.clientId);
  url.searchParams.set("returnTo", settings.postLogoutUri);
  return authRedirect(url);
}
