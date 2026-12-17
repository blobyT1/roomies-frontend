import { createApiClient } from "#lib/server/api.js";
import { aiRequestStatus, draftMembers, resolveAiHousehold } from "#lib/server/ai-household.js";
import { draftError, issueDraftTicket, readDraftRequest } from "#lib/server/ai-draft-requests.js";

export async function POST(event) {
  const input = await readDraftRequest(event);
  if (input instanceof Response) return input;
  const { type, householdId, instruction } = input;
  if (typeof instruction !== "string" || !instruction.trim() || instruction.length > 2000) {
    return draftError(400, "Beschreibe deinen Entwurf mit 1 bis 2000 Zeichen.");
  }

  try {
    const api = createApiClient(event);
    const household = await resolveAiHousehold(event, api, householdId);
    if (!household) return draftError(403, "Prüfe die aktuell gewählte WG.");
    const members = type === "EXPENSE" ? await draftMembers(api, household.householdId) : [];
    const { data } = await api.post("/api/ai/drafts", {
      type, householdId: household.householdId, instruction: instruction.trim(),
    }, { timeout: 30_000, signal: event.request.signal });

    if (data?.type !== type || !data.draft || typeof data.draft !== "object" || Array.isArray(data.draft)
        || !Array.isArray(data.missingFields) || !Array.isArray(data.messages)) {
      return draftError(502, "Die KI hat keinen gültigen Entwurf geliefert.");
    }
    const draftId = issueDraftTicket(event.locals.session, household.householdId, type, event.locals.superAdminSelection?.scope);
    if (!draftId) return draftError(503, "Der Entwurfsdienst ist gerade ausgelastet.");
    return Response.json({ type, draft: data.draft, missingFields: data.missingFields, messages: data.messages,
      draftId, members, verifiedCreator: household.memberId ?? null });
  } catch (cause) {
    const status = aiRequestStatus(cause);
    if (status === 401 || status === 403) return draftError(status, "Deine Sitzung oder WG-Auswahl ist nicht mehr gültig.");
    if (status === 404) return draftError(404, "Die WG ist nicht mehr verfügbar.");
    if (cause?.code === "ECONNABORTED" || cause?.code === "ETIMEDOUT" || status === 504) {
      return draftError(504, "Die KI-Antwort dauert zu lange. Du kannst einen neuen Entwurf anfordern.");
    }
    if (status === 503) return draftError(503, "Der Entwurfsdienst ist derzeit nicht verfügbar.");
    return draftError(502, "Der Entwurf konnte nicht geladen werden.");
  }
}
