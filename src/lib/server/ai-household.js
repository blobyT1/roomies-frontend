import { isHttpError, isRedirect } from "@sveltejs/kit";
import { apiStatus } from "./api.js";
import { isActiveMember, loadHouseholdContext, loadHouseholds } from "./household-context.js";

export async function resolveAiHousehold(event, api, householdId) {
  if (event.locals.session.environment === "REAL") {
    const url = new URL(event.url.pathname, event.url);
    const { membership } = await loadHouseholdContext({ ...event, url }, { onboarding: false, mutation: false });
    return membership.householdId === householdId ? membership : null;
  }
  const households = await loadHouseholds(api);
  return households.some(({ id }) => id === householdId) ? { householdId } : null;
}

export async function draftMembers(api, householdId) {
  const { data } = await api.get("/api/members", { params: { householdId } });
  return data.filter((member) => member.householdId === householdId && isActiveMember(member)
      && typeof member.id === "string" && member.id && typeof member.name === "string")
    .map(({ id, name }) => ({ id, name }));
}

export function aiRequestStatus(cause) {
  return apiStatus(cause) ?? (isHttpError(cause) ? cause.status : isRedirect(cause) ? 403 : undefined);
}
