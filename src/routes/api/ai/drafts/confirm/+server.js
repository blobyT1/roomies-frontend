import { draftFieldLabels, draftLabels, validateDraft } from "#lib/ai-drafts.js";
import { createApiClient } from "#lib/server/api.js";
import { aiRequestStatus, draftMembers, resolveAiHousehold } from "#lib/server/ai-household.js";
import { claimDraftTicket, draftError, readDraftRequest } from "#lib/server/ai-draft-requests.js";

const creationPath = { CHORE: "/api/chores", SHOPPING: "/api/shopping-items", EXPENSE: "/api/expenses" };
const uncertain = "Der Speicherstatus ist unklar. Prüfe zuerst die Liste, bevor du einen neuen Entwurf erstellst.";

export async function POST(event) {
  const input = await readDraftRequest(event);
  if (input instanceof Response) return input;
  const { type, householdId, draftId, draft } = input;
  if (typeof draftId !== "string" || draftId.length !== 36 || !draft || typeof draft !== "object" || Array.isArray(draft)) {
    return draftError(400, "Die Bestätigung ist ungültig.");
  }

  let finish;
  try {
    const api = createApiClient(event);
    const household = await resolveAiHousehold(event, api, householdId);
    if (!household || (event.locals.session.environment === "REAL" && !household.memberId)) {
      return draftError(403, "Prüfe die aktuell gewählte WG.");
    }
    const members = type === "EXPENSE" ? await draftMembers(api, household.householdId) : [];
    const { payload, missingFields } = validateDraft(type, draft, members, household.memberId);
    if (missingFields.length) {
      return draftError(400, "Prüfe diese Felder: " + missingFields.map((key) => draftFieldLabels[key]).join(", ") + ".",
        { missingFields });
    }
    finish = claimDraftTicket(draftId, event.locals.session, household.householdId, type, event.locals.superAdminSelection?.scope);
    if (!finish) return draftError(409, "Dieser Entwurf läuft bereits, wurde verwendet oder ist abgelaufen.", { blocked: true });
    if (type !== "EXPENSE") payload.householdId = household.householdId;

    const result = await api.post(creationPath[type], payload);
    finish();
    if (result.status !== 201) return draftError(502, uncertain, { blocked: true });
    return Response.json({ success: draftLabels[type] + " wurde erstellt." }, { status: 201 });
  } catch (cause) {
    const status = aiRequestStatus(cause);
    if (status === 401 || status === 403) {
      finish?.(true);
      return draftError(status, "Deine Sitzung oder WG-Auswahl ist nicht mehr gültig.");
    }
    if (status === 400 || status === 404 || status === 409) {
      finish?.(true);
      return draftError(status, "Speichern abgelehnt. Prüfe die Eingaben und die noch verfügbaren WG-Mitglieder.");
    }
    finish?.();
    return finish ? draftError(502, uncertain, { blocked: true })
      : draftError(502, "Die WG-Daten konnten für die Bestätigung nicht geprüft werden.");
  }
}
