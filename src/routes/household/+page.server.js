import { fail } from "@sveltejs/kit";
import { apiActionFailure, apiErrorMessage, apiStatus, createApiClient } from "#lib/server/api.js";
import { selectedHouseholdId } from "#lib/server/household-context.js";

function readText(formData, name) {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export async function load(event) {
  const api = createApiClient(event);
  const householdId = selectedHouseholdId(event) ?? "";
  const membership = event.locals.householdContext?.membership;

  try {
    const { data } = await api.get(membership ? `/api/households/${encodeURIComponent(householdId)}` : "/api/households");
    if (membership && data.id !== householdId) return { householdId, households: [], error: "This household is unavailable." };
    const households = (membership ? [data] : data).map(({ id, name, address, place }) => ({ id, name, address, place }));
    return { householdId, households, error: "" };
  } catch (error) {
    const fallback = apiStatus(error) === 404 ? "This household is unavailable." : "Could not load households. Please try again.";
    return { householdId, households: [], error: apiErrorMessage(error, fallback) };
  }
}

export const actions = {
  createHousehold: async (event) => {
    const { request, url } = event;
    const householdId = url.searchParams.get("householdId") ?? "";
    if (event.locals.session.environment !== "DEMO") {
      return fail(403, { householdId, error: "Use household onboarding to create a household in Roomies." });
    }
    const api = createApiClient(event);
    const formData = await request.formData();
    const values = {
      name: readText(formData, "name"),
      address: readText(formData, "address"),
      place: readText(formData, "place"),
    };
    const context = { householdId, values };

    if (!values.name || !values.address || !values.place) {
      return fail(400, { ...context, error: "Enter the household’s name, address and place." });
    }

    try {
      const { data } = await api.post("/api/households", values);
      return { householdId, createdHouseholdId: data.id, success: "Household added." };
    } catch (error) {
      const status = apiStatus(error);
      if (status === 400) {
        return fail(400, { ...context, error: "The backend rejected the household. Check its name, address and place." });
      }
      return apiActionFailure(error, context, "Could not add the household. Refresh the list before trying again.");
    }
  },
  rotateJoinCode: async (event) => {
    const householdId = selectedHouseholdId(event);
    if (event.locals.householdContext?.membership.role !== "ADMIN") {
      return fail(403, { householdId, error: "Only a household admin can generate a Join Code." });
    }
    const api = createApiClient(event);
    try {
      const { data } = await api.post(`/api/onboarding/households/${encodeURIComponent(householdId)}/join-code/rotate`);
      return { householdId, success: "New Join Code generated. The previous code is now invalid.",
        joinCode: { code: data.code, expiresAt: data.expiresAt } };
    } catch (error) {
      if (apiStatus(error) === 404) return fail(404, { householdId, error: "This household is unavailable." });
      return apiActionFailure(error, { householdId }, "Could not regenerate the Join Code. Please try again.");
    }
  },
};
