import { createHash, randomUUID } from "node:crypto";
import { isDraftType } from "#lib/ai-drafts.js";
import { isEnvironment } from "./environments.js";

const tickets = new Map();
const maxTickets = 256;
const lifetime = 15 * 60_000;

export function draftError(status, error, details = {}) {
  return Response.json({ error, ...details }, { status });
}

export async function readDraftRequest({ locals, request, url }) {
  const session = locals.session;
  if (!isEnvironment(session?.environment) || !session.user?.sub || !session.accessToken?.trim()) {
    return draftError(401, "Melde dich erneut an, um KI-Entwürfe zu nutzen.");
  }
  if (request.headers.get("origin") !== url.origin) return draftError(403, "Diese Anfrage ist nicht erlaubt.");
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return draftError(415, "Sende die Anfrage als JSON.");
  }
  let input;
  try {
    input = await request.json();
  } catch {
    return draftError(400, "Die Anfrage ist ungültig.");
  }
  const { householdId, type } = input ?? {};
  if (typeof householdId !== "string" || !householdId.trim() || householdId.length > 128 || !isDraftType(type)) {
    return draftError(400, "Wähle eine gültige WG und einen Entwurfstyp.");
  }
  return input;
}

function scopeKey(session, householdId, type, adminContext) {
  const fingerprint = createHash("sha256").update(session.accessToken).digest("base64url");
  return JSON.stringify([session.user.sub, session.environment, fingerprint, householdId, type, adminContext]);
}

export function issueDraftTicket(session, householdId, type, adminContext) {
  const now = Date.now();
  for (const [id, ticket] of tickets) {
    if (!ticket.saving && ticket.expires <= now) tickets.delete(id);
  }
  if (tickets.size >= maxTickets) return null;
  const id = randomUUID();
  tickets.set(id, { scope: scopeKey(session, householdId, type, adminContext), expires: now + lifetime, saving: false });
  return id;
}

export function claimDraftTicket(id, session, householdId, type, adminContext) {
  const ticket = tickets.get(id);
  if (!ticket || ticket.saving || ticket.expires <= Date.now()
    || ticket.scope !== scopeKey(session, householdId, type, adminContext)) {
    return null;
  }
  ticket.saving = true;
  return (allowRetry = false) => {
    if (allowRetry) ticket.saving = false;
    else tickets.delete(id);
  };
}
