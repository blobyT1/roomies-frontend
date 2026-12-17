import { error, redirect } from "@sveltejs/kit";
import { dev } from "$app/env";
import { apiErrorMessage, apiStatus, createApiClient } from "./api.js";
import { clearSuperAdminSelection } from "./auth-cookies.js";

const preference = "roomies-household";

function preferenceOptions(event) {
  return { path: "/", httpOnly: true, sameSite: "lax", secure: !dev || event.url.protocol === "https:" };
}

export function clearHouseholdPreference(event) {
  if (event.cookies.get(preference)) event.cookies.delete(preference, preferenceOptions(event));
}

export async function loadHouseholdContext(event, { onboarding, mutation }) {
  const api = createApiClient(event);
  const selection = event.locals.superAdminSelection;
  let memberships;
  let superAdmin;
  try {
    const { data, headers } = await api.get("/api/onboarding/memberships");
    superAdmin = headers["x-roomies-super-admin"] === "true";
    memberships = data.map(({ householdId, householdName, memberId, memberName, role }) =>
      ({ householdId, householdName, memberId, memberName, role }));
  } catch (cause) {
    const status = apiStatus(cause);
    if (selection && (status === 401 || status === 403)) clearSuperAdminSelection(event);
    error(status === 401 || status === 403 ? status : 503,
      apiErrorMessage(cause, "Could not load your household memberships. Please try again."));
  }

  if (selection && (!superAdmin || memberships.length !== 1
    || memberships[0].householdId !== selection.householdId || memberships[0].memberId !== selection.memberId)) {
    clearSuperAdminSelection(event);
    error(403, "Diese Super-Admin-Auswahl ist nicht mehr gültig.");
  }
  if (onboarding) return { memberships, membership: null, superAdmin };
  if (memberships.length === 0) redirect(303, "/onboarding");

  const requested = event.url.searchParams.get("householdId");
  if (mutation && !requested) error(400, "Select a household before submitting this form.");
  const saved = selection?.householdId ?? event.cookies.get(preference);
  const membership = requested === null
    ? memberships.find(({ householdId }) => householdId === saved) ?? memberships[0]
    : memberships.find(({ householdId }) => householdId === requested);
  if (!membership) error(403, "This household is unavailable. Open the dashboard to select an active household.");

  if (!selection && membership.householdId !== saved) {
    event.cookies.set(preference, membership.householdId, preferenceOptions(event));
  }
  return { memberships, membership, superAdmin };
}

export function selectedHouseholdId({ url, locals }) {
  // Keep SvelteKit's page loads reactive to household changes in the URL.
  const requested = url.searchParams.get("householdId");
  return locals.householdContext?.membership?.householdId ?? requested;
}

export async function loadHouseholds(api, context) {
  if (context) return context.memberships.map(({ householdId, householdName }) => ({ id: householdId, name: householdName }));
  const { data } = await api.get("/api/households");
  return data.map(({ id, name }) => ({ id, name }));
}

export function isActiveMember({ status }) {
  return status == null || status === "ACTIVE";
}
