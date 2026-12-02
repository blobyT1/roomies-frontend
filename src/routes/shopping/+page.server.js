import { fail } from "@sveltejs/kit";
import { apiActionFailure, apiErrorMessage, apiStatus, createApiClient } from "#lib/server/api.js";
import { loadHouseholds, selectedHouseholdId } from "#lib/server/household-context.js";
import { keepPageInRange, requestedPage } from "#lib/server/list-pagination.js";
import { shoppingPointOptions } from "#lib/points.js";

async function loadShoppingPage(api, householdId, status, pageNumber) {
  const { data } = await api.get("/api/shopping-items/paged", {
    params: { householdId, status, pageNumber },
  });
  return {
    items: data.content.filter((item) => item.householdId === householdId && item.status === status),
    pagination: { number: data.number, totalPages: data.totalPages },
  };
}

async function loadBuyers(api, householdId) {
  const { data } = await api.get("/api/members", { params: { householdId } });
  return data.filter((member) => member.householdId === householdId).map(({ id, name }) => ({ id, name }));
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
  const result = { households: [], householdId: "", status, items: [], pagination: null, buyers: [], error: "", buyerError: "" };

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

  const [shoppingPage, buyers] = await Promise.allSettled([
    loadShoppingPage(api, result.householdId, status, requestedPage(url)),
    status === "BOUGHT" || event.locals.session.environment === "DEMO" ? loadBuyers(api, result.householdId) : [],
  ]);
  if (shoppingPage.status === "fulfilled") {
    keepPageInRange(url, shoppingPage.value.pagination);
    Object.assign(result, shoppingPage.value);
  } else {
    result.error = apiErrorMessage(shoppingPage.reason, "Could not load shopping items for this household. Please try again.");
  }
  if (buyers.status === "fulfilled") result.buyers = buyers.value;
  else result.buyerError = apiErrorMessage(buyers.reason, "Could not load buyers for this household.");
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
      points: readText(formData, "points"),
    };

    if (!householdId?.trim()) {
      return fail(400, { householdId, values, error: "Select a household before adding an item." });
    }
    if (!values.name) {
      return fail(400, { householdId, values, error: "Enter an item name." });
    }
    const points = Number(values.points);
    if (!shoppingPointOptions.includes(points) || String(points) !== values.points) {
      return fail(400, { householdId, values, error: "Choose 1 to 5 Shopping Points." });
    }

    try {
      await api.post("/api/shopping-items", {
        name: values.name,
        quantity: values.quantity || undefined,
        notes: values.notes || undefined,
        householdId,
        points,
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
    const buyer = event.locals.session.environment === "DEMO" ? readText(formData, "memberId") : "";

    if (!householdId?.trim() || !itemId) {
      return fail(400, { householdId, error: "Select a household and an item to mark as bought." });
    }

    const unavailable = "This item is no longer available in the selected household.";
    const alreadyBought = "Only open items can be marked as bought. Refresh the list to see its current status.";
    try {
      const { data: item } = await api.get(`/api/shopping-items/${encodeURIComponent(itemId)}`);
      if (item.householdId !== householdId) {
        return fail(404, { householdId, error: unavailable });
      }
      if (item.status === "BOUGHT") return fail(409, { householdId, error: alreadyBought });
      if (buyer && !(await loadBuyers(api, householdId)).some(({ id }) => id === buyer)) {
        return fail(400, { householdId, error: "Choose a buyer from the selected household." });
      }

      await api.put(`/api/shopping-items/${encodeURIComponent(itemId)}/buy`, buyer ? { memberId: buyer } : undefined);
      return { householdId, success: "Item marked as bought." };
    } catch (error) {
      const status = apiStatus(error);
      if (status === 400 || status === 409) return fail(status, { householdId, error: alreadyBought });
      if (status === 404) {
        return fail(404, { householdId, error: unavailable });
      }
      return apiActionFailure(error, { householdId }, "Could not mark the item as bought. Refresh the list before trying again.");
    }
  },
};
