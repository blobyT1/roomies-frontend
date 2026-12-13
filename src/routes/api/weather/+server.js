import { isHttpError, isRedirect, json } from "@sveltejs/kit";
import { apiStatus, createApiClient } from "#lib/server/api.js";
import { isEnvironment } from "#lib/server/environments.js";
import { loadHouseholdContext, loadHouseholds } from "#lib/server/household-context.js";

const codes = {
  400: "INVALID_HOUSEHOLD_ID", 401: "UNAUTHENTICATED", 403: "HOUSEHOLD_FORBIDDEN",
  404: "HOUSEHOLD_NOT_FOUND", 422: "LOCATION_UNAVAILABLE", 503: "WEATHER_UNAVAILABLE",
};

function failure(status) {
  const code = codes[status] ?? codes[503];
  return json({ code }, { status: codes[status] ? status : 503 });
}

export async function GET(event) {
  const { url, locals, request } = event;
  if (!locals.session?.accessToken || !isEnvironment(locals.session.environment)) return failure(401);
  const householdId = url.searchParams.get("householdId");
  if (!householdId?.trim() || householdId.length > 128 || /[\u0000-\u001f/\\]/u.test(householdId)
    || householdId === "." || householdId === "..") return failure(400);

  try {
    const api = createApiClient(event);
    if (locals.session.environment === "REAL") {
      // The active household comes from the same server-side preference as the application pages.
      const activeUrl = new URL(url.pathname, url);
      const { membership } = await loadHouseholdContext({ ...event, url: activeUrl }, { onboarding: false, mutation: false });
      if (membership.householdId !== householdId) return failure(403);
    } else {
      const households = await loadHouseholds(api);
      if (!households.some(({ id }) => id === householdId)) return failure(403);
    }

    const { data } = await api.get(`/api/households/${encodeURIComponent(householdId)}/weather`, {
      timeout: 15_000, signal: request.signal,
    });
    return json(data);
  } catch (cause) {
    const status = apiStatus(cause) ?? (isHttpError(cause) ? cause.status : isRedirect(cause) ? 403 : 503);
    if (status === 422 && cause.response?.data?.code === "LOCATION_AMBIGUOUS") {
      return json({ code: "LOCATION_AMBIGUOUS" }, { status });
    }
    return failure(status);
  }
}
