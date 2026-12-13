import { apiErrorMessage, createApiClient } from "#lib/server/api.js";
import { loadHouseholds, selectedHouseholdId } from "#lib/server/household-context.js";

export async function load(event) {
  const { locals, url } = event;
  const requestedId = selectedHouseholdId(event);
  const result = { households: [], householdId: "", memberId: "", householdError: "" };
  try {
    result.households = await loadHouseholds(createApiClient(event), locals.householdContext);
  } catch (cause) {
    result.householdError = apiErrorMessage(cause, "Die Haushalte konnten nicht geladen werden.", "de");
    return result;
  }
  if (!requestedId) return result;
  if (!result.households.some(({ id }) => id === requestedId)) {
    result.householdError = "Dieser Haushalt ist nicht verfügbar. Wähle einen anderen Haushalt.";
    return result;
  }
  result.householdId = requestedId;
  if (locals.session.environment === "DEMO") result.memberId = url.searchParams.get("memberId") ?? "";
  return result;
}
