import { isHttpError, isRedirect } from "@sveltejs/kit";
import { apiStatus, createApiClient } from "#lib/server/api.js";
import { isEnvironment } from "#lib/server/environments.js";
import { loadHouseholdContext, loadHouseholds } from "#lib/server/household-context.js";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const signIn = "Melde dich an, um den Chat zu nutzen.";

function chatError(status, message) {
  return Response.json({ error: message }, { status });
}

async function chatHousehold(event, api, householdId) {
  if (event.locals.session.environment === "REAL") {
    // Resolve the active household using the same verified preference as the pages.
    const url = new URL(event.url.pathname, event.url);
    const { membership } = await loadHouseholdContext({ ...event, url }, { onboarding: false, mutation: false });
    return membership.householdId === householdId ? membership.householdId : null;
  }

  const households = await loadHouseholds(api);
  return households.find(({ id }) => id === householdId)?.id;
}

export async function POST(event) {
  const { request, url, locals } = event;
  const { environment, accessToken } = locals.session ?? {};
  if (!isEnvironment(environment) || typeof accessToken !== "string" || !accessToken.trim()) {
    return chatError(401, locals.needsReauthentication ? "Deine Sitzung ist abgelaufen. Melde dich erneut an." : signIn);
  }
  if (request.headers.get("origin") !== url.origin) return chatError(403, "Diese Chat-Anfrage ist nicht erlaubt.");
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return chatError(415, "Sende die Chat-Anfrage als JSON.");
  }

  let input;
  try {
    input = await request.json();
  } catch {
    return chatError(400, "Die Chat-Anfrage ist ungültig.");
  }

  const { householdId, conversationId, message } = input ?? {};
  if (typeof householdId !== "string" || !householdId.trim() || householdId.length > 128) {
    return chatError(400, "Wähle zuerst eine WG aus, um den Chat zu nutzen.");
  }
  if (typeof conversationId !== "string" || conversationId.length !== 36 || !uuid.test(conversationId)) {
    return chatError(400, "Die Unterhaltung konnte nicht zugeordnet werden. Lade die Seite neu.");
  }
  if (typeof message !== "string" || !message.trim() || message.length > 2000) {
    return chatError(400, "Gib eine Nachricht mit 1 bis 2000 Zeichen ein.");
  }

  try {
    const api = createApiClient(event);
    const verifiedHouseholdId = await chatHousehold(event, api, householdId);
    if (!verifiedHouseholdId) return chatError(403, "Diese WG ist für den Chat nicht verfügbar. Prüfe deine WG-Auswahl.");

    const { data } = await api.post("/api/ai/chat", {
      householdId: verifiedHouseholdId, conversationId, message: message.trim(),
    }, { timeout: 60_000, signal: request.signal });
    if (typeof data?.reply !== "string" || !data.reply.trim()) {
      return chatError(502, "Der Chat hat keine gültige Antwort geliefert. Versuche es erneut.");
    }
    return Response.json({ reply: data.reply });
  } catch (cause) {
    const status = apiStatus(cause) ?? (isHttpError(cause) ? cause.status : undefined);
    if (status === 401) return chatError(401, "Deine Anmeldung ist nicht mehr gültig. Melde dich erneut an.");
    if (status === 403 || isRedirect(cause)) return chatError(403, "Für diese WG ist der Chat nicht verfügbar. Prüfe deine WG-Auswahl.");
    if (cause?.code === "ECONNABORTED" || cause?.code === "ETIMEDOUT" || status === 504) {
      return chatError(504, "Die Antwort dauert zu lange. Versuche es erneut.");
    }
    if (status === 503) return chatError(503, "Der Chat ist zurzeit nicht verfügbar. Versuche es später erneut.");
    return chatError(502, "Der Chat konnte keine Antwort laden. Versuche es erneut.");
  }
}
