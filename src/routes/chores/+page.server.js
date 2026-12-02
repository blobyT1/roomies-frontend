import { fail } from "@sveltejs/kit";
import { apiActionFailure, apiErrorMessage, apiStatus, createApiClient } from "#lib/server/api.js";
import { isActiveMember, loadHouseholds, selectedHouseholdId } from "#lib/server/household-context.js";
import { keepPageInRange, requestedPage } from "#lib/server/list-pagination.js";
import { weekdays } from "./weekdays.js";
import { chorePointOptions } from "#lib/points.js";

const statuses = ["OPEN", "ASSIGNED", "DONE"];

async function loadMembers(api, householdId) {
  const { data } = await api.get("/api/members", { params: { householdId } });
  return data.filter((member) => member.householdId === householdId)
    .map((member) => ({ id: member.id, name: member.name, active: isActiveMember(member) }));
}

async function loadChorePage(api, householdId, status, assignedMemberId, pageNumber) {
  const { data } = await api.get("/api/chores/paged", {
    params: { householdId, status, assignedMemberId, pageNumber },
  });
  if (data.content.some((chore) => chore.householdId !== householdId)) {
    throw new Error("The chore page does not match the selected household.");
  }
  return { chores: data.content, pagination: { number: data.number, totalPages: data.totalPages } };
}

async function loadRotations(api, householdId) {
  const { data } = await api.get("/api/chore-rotations", { params: { householdId } });
  return data.filter((rotation) => rotation.householdId === householdId);
}

function getNextMemberId(rotation, eligibleIds) {
  const { orderedMemberIds, nextMemberIndex, currentChoreId } = rotation;
  if (!Number.isInteger(nextMemberIndex) || nextMemberIndex < 0 || nextMemberIndex >= orderedMemberIds.length) {
    return null;
  }

  // A reserved occurrence still uses nextMemberIndex until the backend advances the plan.
  const offset = currentChoreId ? 1 : 0;
  const start = (nextMemberIndex + offset) % orderedMemberIds.length;
  if (!eligibleIds) return orderedMemberIds[start];
  return [...orderedMemberIds.slice(start), ...orderedMemberIds.slice(0, start)].find((id) => eligibleIds.has(id)) ?? null;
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
  const { url, locals } = event;
  const api = createApiClient(event);
  const requestedHouseholdId = selectedHouseholdId(event);
  const context = locals.householdContext;
  const requestedStatus = url.searchParams.get("status");
  const requestedActingMemberId = url.searchParams.get("actingMemberId");
  const filter = requestedStatus === "MINE" || statuses.includes(requestedStatus) ? requestedStatus : "";
  const status = filter === "MINE" ? "ASSIGNED" : filter || undefined;
  const result = {
    households: [], householdId: "", filter, chores: [], pagination: null, rotations: [], members: [],
    actingMemberId: context?.membership.memberId ?? "",
    householdError: "", choresError: "", rotationsError: "", membersError: "",
  };

  try {
    result.households = await loadHouseholds(api, context);
  } catch (error) {
    return { ...result, householdError: apiErrorMessage(error, "Could not load households. Please try again.") };
  }

  if (!requestedHouseholdId || result.households.length === 0) return result;
  if (!result.households.some(({ id }) => id === requestedHouseholdId)) {
    return { ...result, householdError: "This household is unavailable. Select another household." };
  }

  result.householdId = requestedHouseholdId;
  const pageNumber = requestedPage(url);
  const membersRequest = loadMembers(api, requestedHouseholdId);
  const loadPage = (assignedMemberId) => loadChorePage(api, requestedHouseholdId, status, assignedMemberId, pageNumber);
  const chorePageRequest = filter === "MINE" && !context
    ? membersRequest.then((members) => {
      if (!members.some(({ id }) => id === requestedActingMemberId)) return null;
      return loadPage(requestedActingMemberId);
    }, () => null)
    : loadPage(filter === "MINE" ? result.actingMemberId : undefined);
  const [chorePage, members, rotations] = await Promise.allSettled([
    chorePageRequest,
    membersRequest,
    loadRotations(api, requestedHouseholdId),
  ]);

  if (members.status === "fulfilled") {
    result.members = members.value;
    if (!context && result.members.some(({ id }) => id === requestedActingMemberId)) {
      result.actingMemberId = requestedActingMemberId;
    }
  } else {
    result.membersError = apiErrorMessage(members.reason, "Could not load household members. Please try again.");
  }

  if (chorePage.status === "rejected") {
    result.choresError = apiErrorMessage(chorePage.reason, "Could not load chores for this household. Please try again.");
  } else if (chorePage.value) {
    keepPageInRange(url, chorePage.value.pagination);
    Object.assign(result, chorePage.value);
  }

  if (rotations.status === "fulfilled") {
    const choresById = new Map(result.chores.map((chore) => [chore.id, chore]));
    const eligibleIds = context && members.status === "fulfilled"
      ? new Set(members.value.filter(({ active }) => active).map(({ id }) => id)) : null;
    result.rotations = await Promise.all(rotations.value.map(async (rotation) => {
      const { id, title, weekday, points, orderedMemberIds, nextDueDate, currentChoreId, active } = rotation;
      return {
        id, title, weekday, points, orderedMemberIds, nextDueDate, currentChoreId, active,
        nextMemberId: getNextMemberId(rotation, eligibleIds),
        ...await loadCurrentChore(api, rotation, choresById),
      };
    }));
  } else {
    result.rotationsError = apiErrorMessage(rotations.reason, "Could not load recurring chores for this household. Please try again.");
  }

  return result;
}

async function changeChore(event, operation, selfAssign = false) {
  const { request, url, locals } = event;
  const api = createApiClient(event);
  const householdId = selectedHouseholdId(event);
  const membership = locals.householdContext?.membership;
  const formData = await request.formData();
  const choreId = readText(formData, "choreId");
  const assigning = operation === "assign";
  const memberId = assigning && !selfAssign
    ? readText(formData, "memberId") : membership?.memberId ?? url.searchParams.get("actingMemberId");

  if (selfAssign && !memberId?.trim()) {
    return fail(400, { householdId, error: "Select an acting member before assigning a chore to yourself." });
  }
  if (!householdId?.trim() || !choreId || !memberId?.trim()) {
    return fail(400, { householdId, error: "Select a household, a chore and a member." });
  }

  const unavailable = "The chore or member is unavailable in the selected household.";
  const stateError = assigning ? "Only open chores can be assigned." : "Only the assigned member can complete an assigned chore.";
  const choreUrl = `/api/chores/${encodeURIComponent(choreId)}`;
  try {
    const [{ data: chore }, members] = await Promise.all([api.get(choreUrl), loadMembers(api, householdId)]);
    const target = members.find(({ id }) => id === memberId);
    if (chore?.id !== choreId || chore.householdId !== householdId || !target) {
      return fail(404, { householdId, error: unavailable });
    }
    if (assigning && (selfAssign || membership) && chore.rotationId) {
      return fail(400, { householdId, error: "Recurring chores are assigned by their rotation." });
    }
    if (assigning && membership && !target.active) {
      return fail(400, { householdId, error: "Choose an active household member." });
    }
    if (!assigning && chore.assignedMemberId !== memberId) {
      return fail(membership ? 403 : 400, { householdId, error: "You can only complete a chore assigned to you." });
    }
    if (chore.status !== (assigning ? "OPEN" : "ASSIGNED")) {
      return fail(400, { householdId, error: `${stateError} Refresh the list to see its current status.` });
    }

    await api.put(`${choreUrl}/${operation}`, undefined, {
      params: { memberId },
    });
    return { householdId, success: selfAssign ? "Chore assigned to you." : assigning ? "Chore assigned." : "Chore completed." };
  } catch (error) {
    const status = apiStatus(error);
    if (status === 400) {
      return fail(400, { householdId, error: `${stateError} Refresh the list to see its current status.` });
    }
    if (status === 404) return fail(404, { householdId, error: unavailable });
    return apiActionFailure(error, { householdId }, `Could not ${operation} the chore. Refresh the list before trying again.`);
  }
}

export const actions = {
  createChore: async (event) => {
    const { request, locals } = event;
    const api = createApiClient(event);
    const householdId = selectedHouseholdId(event);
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
    if (!chorePointOptions.includes(points) || String(points) !== values.points) {
      return fail(400, { ...context, error: "Choose 1, 3, 5, 10 or 15 Chore Points." });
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
        const householdMemberIds = new Set(members.filter(({ active }) => !locals.householdContext || active).map(({ id }) => id));
        if (!values.memberIds.every((id) => householdMemberIds.has(id))) {
          return fail(400, { ...context, error: locals.householdContext ? "Select active members from the current household." : "Select members from the current household." });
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
  assignToMe: (event) => changeChore(event, "assign", true),
  completeChore: (event) => changeChore(event, "complete"),
};
