import axios from "axios";
import { API_BASE_URL } from "$app/env/private";

const requestTimeout = 10_000;

export async function load({ url }) {
  const requestedHouseholdId = url.searchParams.get("householdId");
  const result = { households: [], householdId: "", items: [], error: "" };
  const apiBaseUrl = API_BASE_URL.replace(/\/+$/, "");

  try {
    const { data } = await axios.get(`${apiBaseUrl}/api/households`, {
      timeout: requestTimeout,
    });
    result.households = data.map(({ id, name }) => ({ id, name }));
  } catch {
    return { ...result, error: "Could not load households. Please try again." };
  }

  if (!requestedHouseholdId || result.households.length === 0) {
    return result;
  }

  if (!result.households.some(({ id }) => id === requestedHouseholdId)) {
    return { ...result, error: "This household is unavailable. Select another household." };
  }

  result.householdId = requestedHouseholdId;

  try {
    const { data } = await axios.get(`${apiBaseUrl}/api/shopping-items`, {
      params: { householdId: result.householdId },
      timeout: requestTimeout,
    });
    result.items = data.filter((item) => item.householdId === result.householdId);
  } catch {
    result.error = "Could not load shopping items for this household. Please try again.";
  }

  return result;
}
