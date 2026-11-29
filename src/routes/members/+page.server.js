import { fail } from "@sveltejs/kit";
import { apiActionFailure, apiErrorMessage, apiStatus, createApiClient } from "#lib/server/api.js";
import { isActiveMember, loadHouseholds, selectedHouseholdId } from "#lib/server/household-context.js";
import { currentScoreMonth, isScoreMonth, loadRoomieScores } from "#lib/server/roomie-scores.js";

const householdUnavailable = "This household is unavailable. Select another household.";

function readText(formData, name) {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

async function loadMembers(api, householdId) {
  const { data } = await api.get("/api/members", { params: { householdId } });
  return data.filter((member) => member.householdId === householdId);
}

export async function load(event) {
  const api = createApiClient(event);
  const requestedHouseholdId = selectedHouseholdId(event);
  const currentMonth = currentScoreMonth();
  const requestedMonth = event.url.searchParams.get("month") || currentMonth;
  const validMonth = isScoreMonth(requestedMonth) && requestedMonth <= currentMonth;
  const result = {
    households: [], householdId: "", members: [], error: "", scores: [],
    scoreMonth: validMonth ? requestedMonth : currentMonth, currentMonth, scoreError: "",
  };

  try {
    result.households = await loadHouseholds(api, event.locals.householdContext);
  } catch (error) {
    return { ...result, error: apiErrorMessage(error, "Could not load households. Please try again.") };
  }

  if (!requestedHouseholdId || result.households.length === 0) return result;
  if (!result.households.some(({ id }) => id === requestedHouseholdId)) {
    return { ...result, error: householdUnavailable };
  }

  result.householdId = requestedHouseholdId;
  const [members, scores] = await Promise.allSettled([
    loadMembers(api, result.householdId),
    validMonth ? loadRoomieScores(api, result.householdId, result.scoreMonth) : [],
  ]);
  if (members.status === "fulfilled") {
    result.members = members.value
      .map(({ id, name, email, role, status }) => ({ id, name, email, role, status: status ?? "ACTIVE" }));
  } else {
    result.error = apiErrorMessage(members.reason, "Could not load members for this household. Please try again.");
  }
  if (!validMonth) {
    result.scoreError = "Choose a valid month up to the current month.";
  } else if (scores.status === "fulfilled") {
    result.scores = scores.value;
  } else {
    result.scoreError = apiErrorMessage(scores.reason, "Could not load the Roomie Score leaderboard. Please try again.");
  }

  return result;
}

export const actions = {
  createMember: async (event) => {
    const { request, url } = event;
    const householdId = url.searchParams.get("householdId");
    if (event.locals.session.environment !== "DEMO") {
      return fail(403, { householdId, error: "Invite members through your household Join Code in Roomies." });
    }
    const api = createApiClient(event);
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
      const status = apiStatus(error);
      if (status === 400) return fail(400, { ...context, error: "Check the member’s name and email address." });
      if (status === 404) return fail(404, { ...context, error: householdUnavailable });
      return apiActionFailure(error, context, "Could not add the member. Refresh the list before trying again.");
    }
  },
  deactivateMember: async (event) => {
    const householdId = selectedHouseholdId(event);
    const membership = event.locals.householdContext?.membership;
    if (membership?.role !== "ADMIN") {
      return fail(403, { householdId, error: "Only a household admin can deactivate members." });
    }
    const id = readText(await event.request.formData(), "memberId");
    const unavailable = "This member is no longer available in the selected household.";
    const inactive = "This member is already inactive. Refresh the list to see their current status.";
    if (!id) return fail(400, { householdId, error: "Select the member to deactivate." });
    if (id === membership.memberId) return fail(403, { householdId, error: "You cannot deactivate your own membership." });

    const api = createApiClient(event);
    try {
      const member = (await loadMembers(api, householdId)).find((member) => member.id === id);
      if (!member) return fail(404, { householdId, error: unavailable });
      if (member.role !== "MEMBER") return fail(403, { householdId, error: "Admin memberships cannot be deactivated here." });
      if (!isActiveMember(member)) return fail(409, { householdId, error: inactive });
      await api.put(`/api/members/${encodeURIComponent(id)}/deactivate`);
      return { householdId, success: "Member deactivated." };
    } catch (error) {
      const status = apiStatus(error);
      if (status === 404) return fail(404, { householdId, error: unavailable });
      if (status === 409) return fail(409, { householdId, error: inactive });
      return apiActionFailure(error, { householdId }, "Could not deactivate the member. Please try again.");
    }
  },
};
