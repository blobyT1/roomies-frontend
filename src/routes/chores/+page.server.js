import axios from "axios";
import { fail } from "@sveltejs/kit";
import { API_BASE_URL } from "$app/env/private";

const api = axios.create({
  baseURL: API_BASE_URL.replace(/\/+$/, ""),
  timeout: 10_000,
});
const statuses = ["OPEN", "ASSIGNED", "DONE"];

async function loadMembers(householdId) {
  const { data } = await api.get("/api/members", { params: { householdId } });
  return data.filter((member) => member.householdId === householdId)
    .map(({ id, name }) => ({ id, name }));
}

async function loadChores(householdId, status) {
  const { data } = await api.get("/api/chores", { params: { householdId, status } });
  return data.filter((chore) => chore.householdId === householdId && (!status || chore.status === status));
}

function readText(formData, name) {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export async function load({ url }) {
  const requestedHouseholdId = url.searchParams.get("householdId");
  const requestedStatus = url.searchParams.get("status");
  const requestedActingMemberId = url.searchParams.get("actingMemberId");
  const filter = requestedStatus === "MINE" || statuses.includes(requestedStatus) ? requestedStatus : "";
  const status = filter === "MINE" ? "ASSIGNED" : filter || undefined;
  const result = {
    households: [], householdId: "", filter, chores: [], members: [], actingMemberId: "",
    householdError: "", choresError: "", membersError: "",
  };

  try {
    const { data } = await api.get("/api/households");
    result.households = data.map(({ id, name }) => ({ id, name }));
  } catch {
    return { ...result, householdError: "Could not load households. Please try again." };
  }

  if (!requestedHouseholdId || result.households.length === 0) return result;
  if (!result.households.some(({ id }) => id === requestedHouseholdId)) {
    return { ...result, householdError: "This household is unavailable. Select another household." };
  }

  result.householdId = requestedHouseholdId;
  const [chores, members] = await Promise.allSettled([
    loadChores(result.householdId, status),
    loadMembers(result.householdId),
  ]);

  if (members.status === "fulfilled") {
    result.members = members.value;
    if (result.members.some(({ id }) => id === requestedActingMemberId)) {
      result.actingMemberId = requestedActingMemberId;
    }
  } else {
    result.membersError = "Could not load household members. Please try again.";
  }

  if (chores.status === "fulfilled") {
    result.chores = filter === "MINE"
      ? chores.value.filter((chore) => result.actingMemberId && chore.assignedMemberId === result.actingMemberId)
      : chores.value;
  } else {
    result.choresError = "Could not load chores for this household. Please try again.";
  }

  return result;
}

async function changeChore({ request, url }, operation) {
  const householdId = url.searchParams.get("householdId");
  const formData = await request.formData();
  const choreId = readText(formData, "choreId");
  const assigning = operation === "assign";
  const memberId = assigning ? readText(formData, "memberId") : url.searchParams.get("actingMemberId");

  if (!householdId?.trim() || !choreId || !memberId?.trim()) {
    return fail(400, { householdId, error: "Select a household, a chore and a member." });
  }

  const unavailable = "The chore or member is unavailable in the selected household.";
  try {
    const [chores, members] = await Promise.all([loadChores(householdId), loadMembers(householdId)]);
    if (!chores.some(({ id }) => id === choreId) || !members.some(({ id }) => id === memberId)) {
      return fail(404, { householdId, error: unavailable });
    }

    await api.put(`/api/chores/${encodeURIComponent(choreId)}/${operation}`, undefined, {
      params: { memberId },
    });
    return { householdId, success: assigning ? "Chore assigned." : "Chore completed." };
  } catch (error) {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined;
    if (status === 400) {
      const message = assigning ? "Only open chores can be assigned." : "Only the assigned member can complete an assigned chore.";
      return fail(400, { householdId, error: `${message} Refresh the list to see its current status.` });
    }
    if (status === 404) return fail(404, { householdId, error: unavailable });
    return fail(502, { householdId, error: `Could not ${operation} the chore. Refresh the list before trying again.` });
  }
}

export const actions = {
  createChore: async ({ request, url }) => {
    const householdId = url.searchParams.get("householdId");
    const formData = await request.formData();
    const values = {
      title: readText(formData, "title"),
      points: readText(formData, "points"),
      deadline: readText(formData, "deadline"),
      notes: readText(formData, "notes"),
    };
    const context = { householdId, values };

    if (!householdId?.trim()) return fail(400, { ...context, error: "Select a household before adding a chore." });
    if (!values.title) return fail(400, { ...context, error: "Enter a title for the chore." });

    const points = Number(values.points);
    if (!Number.isInteger(points) || points < 1 || points > 2_147_483_647) {
      return fail(400, { ...context, error: "Enter a whole number of points between 1 and 2,147,483,647." });
    }

    const date = new Date(`${values.deadline}T00:00:00Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== values.deadline) {
      return fail(400, { ...context, error: "Enter a valid deadline." });
    }

    try {
      await api.post("/api/chores", {
        title: values.title,
        points,
        deadline: values.deadline,
        notes: values.notes || undefined,
        householdId,
      });
      return { householdId, success: "Chore added." };
    } catch (error) {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      if (status === 400) return fail(400, { ...context, error: "Check the chore details and try again." });
      if (status === 404) return fail(404, { ...context, error: "This household is unavailable. Select another household." });
      return fail(502, { ...context, error: "Could not add the chore. Refresh the list before trying again." });
    }
  },
  assignChore: (event) => changeChore(event, "assign"),
  completeChore: (event) => changeChore(event, "complete"),
};
