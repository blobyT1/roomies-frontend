import { fail } from "@sveltejs/kit";
import { apiActionFailure, apiErrorMessage, apiStatus, createApiClient } from "#lib/server/api.js";

const householdUnavailable = "This household is unavailable. Select another household.";

function readText(formData, name) {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export async function load(event) {
  const { url } = event;
  const api = createApiClient(event);
  const requestedHouseholdId = url.searchParams.get("householdId");
  const result = { households: [], householdId: "", members: [], error: "" };

  try {
    const { data } = await api.get("/api/households");
    result.households = data.map(({ id, name }) => ({ id, name }));
  } catch (error) {
    return { ...result, error: apiErrorMessage(error, "Could not load households. Please try again.") };
  }

  if (!requestedHouseholdId || result.households.length === 0) return result;
  if (!result.households.some(({ id }) => id === requestedHouseholdId)) {
    return { ...result, error: householdUnavailable };
  }

  result.householdId = requestedHouseholdId;
  try {
    const { data } = await api.get("/api/members", { params: { householdId: result.householdId } });
    result.members = data.filter((member) => member.householdId === result.householdId)
      .map(({ id, name, email, role }) => ({ id, name, email, role }));
  } catch (error) {
    result.error = apiErrorMessage(error, "Could not load members for this household. Please try again.");
  }

  return result;
}

export const actions = {
  createMember: async (event) => {
    const { request, url } = event;
    const api = createApiClient(event);
    const householdId = url.searchParams.get("householdId");
    const formData = await request.formData();
    const values = { name: readText(formData, "name"), email: readText(formData, "email") };
    const context = { householdId, values };

    if (!householdId?.trim()) return fail(400, { ...context, error: "Select a household before adding a member." });
    if (!values.name) return fail(400, { ...context, error: "Enter the member’s name." });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) {
      return fail(400, { ...context, error: "Enter a valid email address." });
    }

    try {
      await api.post("/api/members", { ...values, householdId });
      return { householdId, success: "Member added." };
    } catch (error) {
      const status = apiStatus(error);
      if (status === 400) return fail(400, { ...context, error: "Check the member’s name and email address." });
      if (status === 404) return fail(404, { ...context, error: householdUnavailable });
      return apiActionFailure(error, context, "Could not add the member. Refresh the list before trying again.");
    }
  },
};
