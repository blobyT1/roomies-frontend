import { dev } from "$app/env";
import {
  AUTH0_DOMAIN, AUTH0_CLIENT_ID, AUTH0_CLIENT_SECRET, AUTH0_AUDIENCE,
  AUTH0_REDIRECT_URI, AUTH0_POST_LOGOUT_REDIRECT_URI, AUTH_SESSION_SECRET,
} from "$app/env/private";

function isAppUrl(url) {
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  return (url.protocol === "https:" || (dev && local && url.protocol === "http:"))
    && !url.username && !url.password && !url.search && !url.hash;
}

export function getAuthSettings() {
  const domain = AUTH0_DOMAIN?.trim();
  const clientId = AUTH0_CLIENT_ID?.trim();
  const clientSecret = AUTH0_CLIENT_SECRET?.trim();
  const audience = AUTH0_AUDIENCE?.trim();
  const postLogoutUri = AUTH0_POST_LOGOUT_REDIRECT_URI?.trim();
  const secret = AUTH_SESSION_SECRET?.trim();
  if (!domain || !clientId || !clientSecret || !audience || !AUTH0_REDIRECT_URI
    || !postLogoutUri || !secret || !/^[\w-]{43}$/.test(secret)) return null;

  try {
    const issuer = new URL(`https://${domain}`);
    const redirectUri = new URL(AUTH0_REDIRECT_URI);
    const postLogoutUrl = new URL(postLogoutUri);
    const key = Buffer.from(secret, "base64url");
    if (issuer.host !== domain.toLowerCase() || issuer.port || key.length !== 32
      || !isAppUrl(redirectUri) || redirectUri.pathname !== "/auth/callback"
      || !isAppUrl(postLogoutUrl) || postLogoutUrl.origin !== redirectUri.origin) return null;
    return { issuer, clientId, clientSecret, audience, redirectUri, postLogoutUri, key };
  } catch {
    return null;
  }
}
