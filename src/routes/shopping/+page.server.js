import axios from "axios";
import { fail } from "@sveltejs/kit";
import { API_BASE_URL } from "$app/env/private";

const requestTimeout = 10_000;
const apiBaseUrl = API_BASE_URL.replace(/\/+$/, "");
const shoppingItemsUrl = `${apiBaseUrl}/api/shopping-items`;

async function loadShoppingItems(householdId, status) {
  const { data } = await axios.get(shoppingItemsUrl, {
    params: { householdId, status },
    timeout: requestTimeout,
  });
  return data.filter((item) => item.householdId === householdId && (!status || item.status === status));
}

function readText(formData, name) {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export async function load({ url }) {
  const requestedHouseholdId = url.searchParams.get("householdId");
  const status = url.searchParams.get("status") === "BOUGHT" ? "BOUGHT" : "OPEN";
  const result = { households: [], householdId: "", status, items: [], error: "" };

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
    result.items = await loadShoppingItems(result.householdId, status);
  } catch {
    result.error = "Could not load shopping items for this household. Please try again.";
  }

  return result;
}

export const actions = {
  createItem: async ({ request, url }) => {
    const householdId = url.searchParams.get("householdId");
    const formData = await request.formData();
    const values = {
      name: readText(formData, "name"),
      quantity: readText(formData, "quantity"),
      notes: readText(formData, "notes"),
    };

    if (!householdId?.trim()) {
      return fail(400, { householdId, values, error: "Select a household before adding an item." });
    }
    if (!values.name) {
      return fail(400, { householdId, values, error: "Enter an item name." });
    }

    try {
      await axios.post(shoppingItemsUrl, {
        name: values.name,
        quantity: values.quantity || undefined,
        notes: values.notes || undefined,
        householdId,
      }, { timeout: requestTimeout });
      return { householdId, success: "Item added to the shopping list." };
    } catch (error) {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      if (status === 400) {
        return fail(400, { householdId, values, error: "Check the item details and try again." });
      }
      if (status === 404) {
        return fail(404, { householdId, values, error: "This household is unavailable. Select another household." });
      }
      return fail(502, { householdId, values, error: "Could not add the item. Refresh the list before trying again." });
    }
  },

  buyItem: async ({ request, url }) => {
    const householdId = url.searchParams.get("householdId");
    const formData = await request.formData();
    const itemId = readText(formData, "itemId");

    if (!householdId?.trim() || !itemId) {
      return fail(400, { householdId, error: "Select a household and an item to mark as bought." });
    }

    const unavailable = "This item is no longer available in the selected household.";
    try {
      const items = await loadShoppingItems(householdId);
      if (!items.some((item) => item.id === itemId)) {
        return fail(404, { householdId, error: unavailable });
      }

      await axios.put(`${shoppingItemsUrl}/${encodeURIComponent(itemId)}/buy`, undefined, {
        timeout: requestTimeout,
      });
      return { householdId, success: "Item marked as bought." };
    } catch (error) {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      if (status === 400) {
        return fail(400, { householdId, error: "Only open items can be marked as bought. Refresh the list to see its current status." });
      }
      if (status === 404) {
        return fail(404, { householdId, error: unavailable });
      }
      return fail(502, { householdId, error: "Could not mark the item as bought. Refresh the list before trying again." });
    }
  },
};
