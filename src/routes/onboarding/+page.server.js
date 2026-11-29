import { fail } from "@sveltejs/kit";
import { apiActionFailure, apiStatus, createApiClient } from "#lib/server/api.js";

export function load({ locals }) {
  const { name, email } = locals.session.user;
  return { profile: { displayName: name ?? "", email: email ?? "" } };
}

async function onboard(event, creating) {
  const api = createApiClient(event);
  const form = await event.request.formData();
  const read = (field) => {
    const value = form.get(field);
    return typeof value === "string" ? value.trim() : "";
  };
  const profile = { displayName: read("displayName"), email: read("email") };
  const household = creating ? { name: read("name"), address: read("address"), place: read("place") } : {};
  const values = { ...household, ...profile };
  const context = { operation: creating ? "create" : "join", values };
  const joinCode = creating ? "" : read("joinCode");

  if (!profile.displayName || profile.displayName.length > 120 || profile.email.length > 254
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)) {
    return fail(400, { ...context, error: "Enter a display name and a valid email address." });
  }
  if (creating && (!household.name || !household.address || !household.place
    || household.name.length > 120 || household.address.length > 240 || household.place.length > 120)) {
    return fail(400, { ...context, error: "Enter the household's name, address and place." });
  }
  if (!creating && (!joinCode || joinCode.length > 128)) {
    return fail(400, { ...context, error: "Enter a valid Join Code." });
  }

  try {
    const { data } = await api.post(creating ? "/api/onboarding/households" : "/api/onboarding/join",
      creating ? values : { ...profile, joinCode });
    const { householdId, householdName, role } = data.membership;
    return {
      success: creating ? "Household created." : "You joined the household.",
      membership: { householdId, householdName, role },
      joinCode: creating ? { code: data.joinCode.code, expiresAt: data.joinCode.expiresAt } : null,
    };
  } catch (error) {
    const status = apiStatus(error);
    if (status === 400) return fail(400, { ...context, error: "Check the details and try again." });
    if (status === 404 && !creating) return fail(404, { ...context, error: "This Join Code is invalid or expired. Ask your household admin for a new code." });
    if (status === 409) return fail(409, { ...context, error: "You already have a membership in this household." });
    return apiActionFailure(error, context, "Could not complete onboarding. Please try again.");
  }
}

export const actions = {
  create: (event) => onboard(event, true),
  join: (event) => onboard(event, false),
};
