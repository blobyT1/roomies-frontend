import axios from "axios";
import { fail } from "@sveltejs/kit";
import { API_BASE_URL } from "$app/env/private";
import { weekdays } from "./weekdays.js";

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

async function loadRotations(householdId) {
  const { data } = await api.get("/api/chore-rotations", { params: { householdId } });
  return data.filter((rotation) => rotation.householdId === householdId);
}

function getNextMemberId(rotation) {
  const { orderedMemberIds, nextMemberIndex, currentChoreId } = rotation;
  if (!Number.isInteger(nextMemberIndex) || nextMemberIndex < 0 || nextMemberIndex >= orderedMemberIds.length) {
    return null;
  }

  // A reserved occurrence still uses nextMemberIndex until the backend advances the plan.
  const offset = currentChoreId ? 1 : 0;
  return orderedMemberIds[(nextMemberIndex + offset) % orderedMemberIds.length];
}

async function loadCurrentChore(rotation, choresById) {
  const { currentChoreId, householdId, id: rotationId } = rotation;
  if (!currentChoreId) return null;

  try {
    const chore = choresById.get(currentChoreId)
      ?? (await api.get(`/api/chores/${encodeURIComponent(currentChoreId)}`)).data;
    if (chore.id === currentChoreId && chore.householdId === householdId && chore.rotationId === rotationId) {
      const { title, assignedMemberId, status } = chore;
      return { title, assignedMemberId, status };
    }
  } catch {
    // A rotation can reserve an occurrence before that occurrence is available.
  }

  return null;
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
    households: [], householdId: "", filter, chores: [], rotations: [], members: [], actingMemberId: "",
    householdError: "", choresError: "", rotationsError: "", membersError: "",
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
  const [chores, members, rotations] = await Promise.allSettled([
    loadChores(result.householdId, status),
    loadMembers(result.householdId),
    loadRotations(result.householdId),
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

  if (rotations.status === "fulfilled") {
    const householdChores = chores.status === "fulfilled" ? chores.value : [];
    const choresById = new Map(householdChores.map((chore) => [chore.id, chore]));
    result.rotations = await Promise.all(rotations.value.map(async (rotation) => {
      const { id, title, weekday, points, orderedMemberIds, nextDueDate, currentChoreId, active } = rotation;
      return {
        id, title, weekday, points, orderedMemberIds, nextDueDate, currentChoreId, active,
        nextMemberId: getNextMemberId(rotation),
        currentChore: await loadCurrentChore(rotation, choresById),
      };
    }));
  } else {
    result.rotationsError = "Could not load recurring chores for this household. Please try again.";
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
      recurrence: readText(formData, "recurrence") || "one-time",
      weekday: readText(formData, "weekday"),
      memberIds: formData.getAll("memberIds").map((value) => typeof value === "string" ? value.trim() : ""),
    };
    const context = { householdId, values };

    if (!householdId?.trim()) return fail(400, { ...context, error: "Select a household before adding a chore." });
    if (!values.title) return fail(400, { ...context, error: "Enter a title for the chore." });

    const points = Number(values.points);
    if (!Number.isInteger(points) || points < 1 || points > 2_147_483_647) {
      return fail(400, { ...context, error: "Enter a whole number of points between 1 and 2,147,483,647." });
    }

    if (values.recurrence !== "one-time" && values.recurrence !== "weekly") {
      return fail(400, { ...context, error: "Select a valid recurrence." });
    }

    const weekly = values.recurrence === "weekly";
    if (weekly) {
      if (!Object.hasOwn(weekdays, values.weekday)) {
        return fail(400, { ...context, error: "Select a weekday for the rotation." });
      }
      const { memberIds } = values;
      if (memberIds.length < 2 || memberIds.includes("") || new Set(memberIds).size !== memberIds.length) {
        return fail(400, { ...context, error: "Select at least two different members for the rotation." });
      }
    } else {
      const date = new Date(`${values.deadline}T00:00:00Z`);
      if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== values.deadline) {
        return fail(400, { ...context, error: "Enter a valid deadline." });
      }
    }

    const chore = { title: values.title, points, notes: values.notes || undefined, householdId };
    try {
      if (weekly) {
        const members = await loadMembers(householdId);
        const householdMemberIds = new Set(members.map(({ id }) => id));
        if (!values.memberIds.every((id) => householdMemberIds.has(id))) {
          return fail(400, { ...context, error: "Select members from the current household." });
        }
        await api.post("/api/chore-rotations", { ...chore, weekday: values.weekday, memberIds: values.memberIds });
        return { householdId, success: "Weekly rotation added." };
      }

      await api.post("/api/chores", { ...chore, deadline: values.deadline });
      return { householdId, success: "Chore added." };
    } catch (error) {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      if (status === 400) {
        return fail(400, { ...context, error: weekly ? "Check the rotation details and try again." : "Check the chore details and try again." });
      }
      if (status === 404) {
        const message = weekly ? "The household or one of the rotation members is unavailable." : "This household is unavailable. Select another household.";
        return fail(404, { ...context, error: message });
      }
      const target = weekly ? "weekly rotation" : "chore";
      return fail(502, { ...context, error: `Could not add the ${target}. Refresh the list before trying again.` });
    }
  },
  assignChore: (event) => changeChore(event, "assign"),
  completeChore: (event) => changeChore(event, "complete"),
};
