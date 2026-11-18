import axios from "axios";
import { fail } from "@sveltejs/kit";
import { API_BASE_URL } from "$app/env/private";

const api = axios.create({
  baseURL: API_BASE_URL.replace(/\/+$/, ""),
  timeout: 10_000,
});
const householdUnavailable = "This household is unavailable. Select another household.";

function readText(formData, name) {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export async function load({ url }) {
  const requestedHouseholdId = url.searchParams.get("householdId");
  const result = { households: [], householdId: "", members: [], error: "" };

  try {
    const { data } = await api.get("/api/households");
    result.households = data.map(({ id, name }) => ({ id, name }));
  } catch {
    return { ...result, error: "Could not load households. Please try again." };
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
  } catch {
    result.error = "Could not load members for this household. Please try again.";
  }

  return result;
}

export const actions = {
  createMember: async ({ request, url }) => {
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
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      if (status === 400) return fail(400, { ...context, error: "Check the member’s name and email address." });
      if (status === 404) return fail(404, { ...context, error: householdUnavailable });
      return fail(502, { ...context, error: "Could not add the member. Refresh the list before trying again." });
    }
  },
};
