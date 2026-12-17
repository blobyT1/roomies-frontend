import { error, fail, redirect } from "@sveltejs/kit";
import { apiStatus, createApiClient } from "#lib/server/api.js";
import { getAuthSettings } from "#lib/server/auth-config.js";
import { clearSuperAdminSelection, writeSuperAdminSelection } from "#lib/server/auth-cookies.js";

const directory = "/api/super-admin/households";
const validId = /^[A-Za-z0-9_-]{1,128}$/;

async function membersOf(api, householdId) {
  const { data } = await api.get(`${directory}/${encodeURIComponent(householdId)}/members`);
  return data;
}

export async function load(event) {
  const selection = event.locals.superAdminSelection;
  const householdId = event.url.searchParams.get("householdId") ?? selection?.householdId ?? "";
  const api = createApiClient(event, { acting: false });
  try {
    const { data: households } = await api.get(directory);
    const household = households.find(({ id }) => id === householdId);
    const members = household ? await membersOf(api, household.id) : [];
    return { households, household, members, acting: selection != null, actingMemberId: selection?.memberId ?? null };
  } catch (cause) {
    const status = apiStatus(cause);
    if (status === 401 || status === 403) {
      error(status, "Dein Konto ist für Super-Admin in REAL nicht freigegeben.");
    }
    error(503, "Die Haushalte konnten nicht geladen werden.");
  }
}

export const actions = {
  start: async (event) => {
    const form = await event.request.formData();
    const householdId = form.get("householdId");
    const memberId = form.get("memberId");
    if (typeof householdId !== "string" || !validId.test(householdId)
      || typeof memberId !== "string" || !validId.test(memberId)) {
      return fail(400, { error: "Wähle einen Haushalt und ein aktives Mitglied aus." });
    }

    try {
      const members = await membersOf(createApiClient(event, { acting: false }), householdId);
      if (!members.some(({ id, status }) => id === memberId && status === "ACTIVE")) {
        return fail(403, { error: "Dieses Mitglied ist in der ausgewählten WG nicht aktiv." });
      }
    } catch (cause) {
      const status = apiStatus(cause);
      if (status === 401 || status === 403 || status === 404) {
        return fail(status, { error: "Du hast keinen Zugriff auf diese Auswahl." });
      }
      return fail(503, { error: "Die Auswahl konnte nicht geprüft werden." });
    }

    await writeSuperAdminSelection(event, getAuthSettings(), householdId, memberId);
    redirect(303, `/?${new URLSearchParams({ householdId })}`);
  },
  stop: (event) => {
    clearSuperAdminSelection(event);
    redirect(303, "/");
  },
};
