import { fail } from "@sveltejs/kit";
import { apiActionFailure, apiErrorMessage, apiStatus, createApiClient } from "#lib/server/api.js";
import { weekdays } from "./weekdays.js";

const statuses = ["OPEN", "ASSIGNED", "DONE"];

async function loadMembers(api, householdId) {
  const { data } = await api.get("/api/members", { params: { householdId } });
  return data.filter((member) => member.householdId === householdId)
    .map(({ id, name }) => ({ id, name }));
}

async function loadChores(api, householdId, status) {
  const { data } = await api.get("/api/chores", { params: { householdId, status } });
  return data.filter((chore) => chore.householdId === householdId && (!status || chore.status === status));
}

async function loadRotations(api, householdId) {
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

async function loadCurrentChore(api, rotation, choresById) {
  const { currentChoreId, householdId, id: rotationId } = rotation;
  if (!currentChoreId) return {};

  try {
    const chore = choresById.get(currentChoreId)
      ?? (await api.get(`/api/chores/${encodeURIComponent(currentChoreId)}`)).data;
    if (chore.id === currentChoreId && chore.householdId === householdId && chore.rotationId === rotationId) {
      const { title, assignedMemberId, status } = chore;
      return { currentChore: { title, assignedMemberId, status } };
    }
  } catch (error) {
    // A rotation can reserve an occurrence before that occurrence is available.
    return { currentChoreError: apiErrorMessage(error) };
  }

  return {};
}

function readText(formData, name) {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export async function load(event) {
  const { url } = event;
  const api = createApiClient(event);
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
  } catch (error) {
    return { ...result, householdError: apiErrorMessage(error, "Could not load households. Please try again.") };
  }

  if (!requestedHouseholdId || result.households.length === 0) return result;
  if (!result.households.some(({ id }) => id === requestedHouseholdId)) {
    return { ...result, householdError: "This household is unavailable. Select another household." };
  }

  result.householdId = requestedHouseholdId;
  const [chores, members, rotations] = await Promise.allSettled([
    loadChores(api, result.householdId, status),
    loadMembers(api, result.householdId),
    loadRotations(api, result.householdId),
  ]);

  if (members.status === "fulfilled") {
    result.members = members.value;
    if (result.members.some(({ id }) => id === requestedActingMemberId)) {
      result.actingMemberId = requestedActingMemberId;
    }
  } else {
    result.membersError = apiErrorMessage(members.reason, "Could not load household members. Please try again.");
  }

  if (chores.status === "fulfilled") {
    result.chores = filter === "MINE"
      ? chores.value.filter((chore) => result.actingMemberId && chore.assignedMemberId === result.actingMemberId)
      : chores.value;
  } else {
    result.choresError = apiErrorMessage(chores.reason, "Could not load chores for this household. Please try again.");
  }

  if (rotations.status === "fulfilled") {
    const householdChores = chores.status === "fulfilled" ? chores.value : [];
    const choresById = new Map(householdChores.map((chore) => [chore.id, chore]));
    result.rotations = await Promise.all(rotations.value.map(async (rotation) => {
      const { id, title, weekday, points, orderedMemberIds, nextDueDate, currentChoreId, active } = rotation;
      return {
        id, title, weekday, points, orderedMemberIds, nextDueDate, currentChoreId, active,
        nextMemberId: getNextMemberId(rotation),
        ...await loadCurrentChore(api, rotation, choresById),
      };
    }));
  } else {
    result.rotationsError = apiErrorMessage(rotations.reason, "Could not load recurring chores for this household. Please try again.");
  }

  return result;
}

async function changeChore(event, operation) {
  const { request, url } = event;
  const api = createApiClient(event);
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
    const [chores, members] = await Promise.all([loadChores(api, householdId), loadMembers(api, householdId)]);
    if (!chores.some(({ id }) => id === choreId) || !members.some(({ id }) => id === memberId)) {
      return fail(404, { householdId, error: unavailable });
    }

    await api.put(`/api/chores/${encodeURIComponent(choreId)}/${operation}`, undefined, {
      params: { memberId },
    });
    return { householdId, success: assigning ? "Chore assigned." : "Chore completed." };
  } catch (error) {
    const status = apiStatus(error);
    if (status === 400) {
      const message = assigning ? "Only open chores can be assigned." : "Only the assigned member can complete an assigned chore.";
      return fail(400, { householdId, error: `${message} Refresh the list to see its current status.` });
    }
    if (status === 404) return fail(404, { householdId, error: unavailable });
    return apiActionFailure(error, { householdId }, `Could not ${operation} the chore. Refresh the list before trying again.`);
  }
}

export const actions = {
  createChore: async (event) => {
    const { request, url } = event;
    const api = createApiClient(event);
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
        const members = await loadMembers(api, householdId);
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
      const status = apiStatus(error);
      if (status === 400) {
        return fail(400, { ...context, error: weekly ? "Check the rotation details and try again." : "Check the chore details and try again." });
      }
      if (status === 404) {
        const message = weekly ? "The household or one of the rotation members is unavailable." : "This household is unavailable. Select another household.";
        return fail(404, { ...context, error: message });
      }
      const target = weekly ? "weekly rotation" : "chore";
      return apiActionFailure(error, context, `Could not add the ${target}. Refresh the list before trying again.`);
    }
  },
  assignChore: (event) => changeChore(event, "assign"),
  completeChore: (event) => changeChore(event, "complete"),
};
