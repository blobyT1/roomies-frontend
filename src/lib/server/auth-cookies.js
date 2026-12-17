import { createHash, randomUUID } from "node:crypto";
import { dev } from "$app/env";
import { EncryptJWT, jwtDecrypt } from "jose";
import { isEnvironment } from "./environments.js";

const transactionLifetime = 10 * 60;
const sessionLifetime = 8 * 60 * 60;
const reauthenticationWindow = 7 * 24 * 60 * 60;
const encryption = { alg: "dir", enc: "A256GCM" };

function cookieOptions(event) {
  return { path: "/", httpOnly: true, sameSite: "lax", secure: !dev || event.url.protocol === "https:" };
}

function cookieName(event, kind) {
  return `${cookieOptions(event).secure ? "__Host-" : ""}roomies-${kind}`;
}

function binding(settings, kind) {
  return JSON.stringify([kind, settings.issuer.href, settings.clientId, settings.audience]);
}

async function writeCookie(event, settings, kind, data, expiry) {
  const sealed = await new EncryptJWT(data)
    .setProtectedHeader(encryption)
    .setIssuer(settings.redirectUri.origin)
    .setAudience(binding(settings, kind))
    .setExpirationTime(expiry)
    .encrypt(settings.key);
  if (sealed.length > 3800) throw new Error("Authentication cookie exceeds size limit");
  event.cookies.set(cookieName(event, kind), sealed, { ...cookieOptions(event), expires: new Date(expiry * 1000) });
}

async function readCookie(sealed, settings, kind) {
  if (!sealed || !settings) return null;
  try {
    const { payload } = await jwtDecrypt(sealed, settings.key, {
      issuer: settings.redirectUri.origin,
      audience: binding(settings, kind),
      requiredClaims: ["exp"],
      keyManagementAlgorithms: [encryption.alg],
      contentEncryptionAlgorithms: [encryption.enc],
    });
    return payload;
  } catch {
    return null;
  }
}

export function writeTransaction(event, settings, transaction) {
  return writeCookie(event, settings, "transaction", transaction, Math.floor(Date.now() / 1000) + transactionLifetime);
}

export function consumeTransaction(event, settings) {
  const name = cookieName(event, "transaction");
  const sealed = event.cookies.get(name);
  event.cookies.delete(name, cookieOptions(event));
  return readCookie(sealed, settings, "transaction");
}

export async function writeSession(event, settings, tokens, environment) {
  const claims = tokens.claims();
  const accessLifetime = tokens.expiresIn();
  const now = Math.floor(Date.now() / 1000);
  const expiry = Math.min(claims?.exp, now + accessLifetime, now + sessionLifetime);
  if (!isEnvironment(environment) || !claims?.sub || !tokens.access_token || tokens.token_type.toLowerCase() !== "bearer"
    || !Number.isFinite(expiry) || expiry <= now) throw new Error("Invalid token lifetime or identity");

  const email = claims.email ?? null;
  clearSuperAdminSelection(event);
  await writeCookie(event, settings, "session", {
    environment,
    user: { sub: claims.sub, name: claims.name || claims.nickname || email || "Roomies user", email },
    accessToken: tokens.access_token,
    logoutHint: typeof claims.sid === "string" ? claims.sid : null,
  }, expiry);
  // This flag carries no identity and lets the UI distinguish expiry from a first visit.
  event.cookies.set(cookieName(event, "previous-session"), "1", {
    ...cookieOptions(event), expires: new Date((expiry + reauthenticationWindow) * 1000),
  });
}

function sessionFingerprint(session) {
  return createHash("sha256").update(session.accessToken).digest("base64url");
}

export async function loadSuperAdminSelection(event, settings, session) {
  if (session?.environment !== "REAL") return null;
  const sealed = event.cookies.get(cookieName(event, "super-admin"));
  if (!sealed) return null;
  const selection = await readCookie(sealed, settings, "super-admin");
  if (selection?.sessionFingerprint === sessionFingerprint(session) && selection.householdId
    && selection.memberId && selection.scope) return selection;
  clearSuperAdminSelection(event);
  return null;
}

export function writeSuperAdminSelection(event, settings, householdId, memberId) {
  const session = event.locals.session;
  return writeCookie(event, settings, "super-admin", {
    householdId, memberId, scope: randomUUID(), sessionFingerprint: sessionFingerprint(session),
  }, session.exp);
}

export function clearSuperAdminSelection(event) {
  const name = cookieName(event, "super-admin");
  if (event.cookies.get(name)) event.cookies.delete(name, cookieOptions(event));
}

export async function loadSession(event, settings) {
  const name = cookieName(event, "session");
  const sealed = event.cookies.get(name);
  const session = await readCookie(sealed, settings, "session");
  if (isEnvironment(session?.environment) && typeof session.accessToken === "string" && session.accessToken.trim()) {
    return { session, needsReauthentication: false };
  }
  if (sealed) event.cookies.delete(name, cookieOptions(event));
  return {
    session: null,
    needsReauthentication: Boolean(sealed || event.cookies.get(cookieName(event, "previous-session"))),
  };
}

export function clearSession(event) {
  for (const kind of ["session", "transaction", "previous-session"]) {
    event.cookies.delete(cookieName(event, kind), cookieOptions(event));
  }
  clearSuperAdminSelection(event);
}
