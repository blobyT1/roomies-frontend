import { fail } from "@sveltejs/kit";
import { apiActionFailure, apiErrorMessage, apiStatus, createApiClient } from "#lib/server/api.js";

function readText(formData, name) {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export async function load(event) {
  const { url } = event;
  const api = createApiClient(event);
  const householdId = url.searchParams.get("householdId") ?? "";

  try {
    const { data } = await api.get("/api/households");
    const households = data.map(({ id, name, address, place }) => ({ id, name, address, place }));
    return { householdId, households, error: "" };
  } catch (error) {
    return { householdId, households: [], error: apiErrorMessage(error, "Could not load households. Please try again.") };
  }
}

export const actions = {
  createHousehold: async (event) => {
    const { request, url } = event;
    const api = createApiClient(event);
    const householdId = url.searchParams.get("householdId") ?? "";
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
};
