import { fail } from "@sveltejs/kit";
import { apiActionFailure, apiErrorMessage, apiStatus, createApiClient } from "#lib/server/api.js";
import { loadHouseholds, selectedHouseholdId } from "#lib/server/household-context.js";

async function loadShoppingItems(api, householdId, status) {
  const { data } = await api.get("/api/shopping-items", {
    params: { householdId, status },
  });
  return data.filter((item) => item.householdId === householdId && (!status || item.status === status));
}

function readText(formData, name) {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export async function load(event) {
  const { url } = event;
  const api = createApiClient(event);
  const requestedHouseholdId = selectedHouseholdId(event);
  const status = url.searchParams.get("status") === "BOUGHT" ? "BOUGHT" : "OPEN";
  const result = { households: [], householdId: "", status, items: [], error: "" };

  try {
    result.households = await loadHouseholds(api, event.locals.householdContext);
  } catch (error) {
    return { ...result, error: apiErrorMessage(error, "Could not load households. Please try again.") };
  }

  if (!requestedHouseholdId || result.households.length === 0) {
    return result;
  }

  if (!result.households.some(({ id }) => id === requestedHouseholdId)) {
    return { ...result, error: "This household is unavailable. Select another household." };
  }

  result.householdId = requestedHouseholdId;

  try {
    result.items = await loadShoppingItems(api, result.householdId, status);
  } catch (error) {
    result.error = apiErrorMessage(error, "Could not load shopping items for this household. Please try again.");
  }

  return result;
}

export const actions = {
  createItem: async (event) => {
    const { request } = event;
    const api = createApiClient(event);
    const householdId = selectedHouseholdId(event);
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
      await api.post("/api/shopping-items", {
        name: values.name,
        quantity: values.quantity || undefined,
        notes: values.notes || undefined,
        householdId,
      });
      return { householdId, success: "Item added to the shopping list." };
    } catch (error) {
      const status = apiStatus(error);
      if (status === 400) {
        return fail(400, { householdId, values, error: "Check the item details and try again." });
      }
      if (status === 404) {
        return fail(404, { householdId, values, error: "This household is unavailable. Select another household." });
      }
      return apiActionFailure(error, { householdId, values }, "Could not add the item. Refresh the list before trying again.");
    }
  },

  buyItem: async (event) => {
    const { request } = event;
    const api = createApiClient(event);
    const householdId = selectedHouseholdId(event);
    const formData = await request.formData();
    const itemId = readText(formData, "itemId");

    if (!householdId?.trim() || !itemId) {
      return fail(400, { householdId, error: "Select a household and an item to mark as bought." });
    }

    const unavailable = "This item is no longer available in the selected household.";
    try {
      const items = await loadShoppingItems(api, householdId);
      if (!items.some((item) => item.id === itemId)) {
        return fail(404, { householdId, error: unavailable });
      }

      await api.put(`/api/shopping-items/${encodeURIComponent(itemId)}/buy`);
      return { householdId, success: "Item marked as bought." };
    } catch (error) {
      const status = apiStatus(error);
      if (status === 400) {
        return fail(400, { householdId, error: "Only open items can be marked as bought. Refresh the list to see its current status." });
      }
      if (status === 404) {
        return fail(404, { householdId, error: unavailable });
      }
      return apiActionFailure(error, { householdId }, "Could not mark the item as bought. Refresh the list before trying again.");
    }
  },
};
