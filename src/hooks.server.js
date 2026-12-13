import { error, redirect } from "@sveltejs/kit";
import { getAuthSettings } from "#lib/server/auth-config.js";
import { loadSession } from "#lib/server/auth-cookies.js";
import { loadHouseholdContext } from "#lib/server/household-context.js";

const protectedSections = new Set(["chores", "shopping", "finances", "members", "household", "roomie-score", "weather"]);

export async function handle({ event, resolve }) {
  const { session, needsReauthentication } = await loadSession(event, getAuthSettings());
  event.locals.session = session;
  event.locals.needsReauthentication = needsReauthentication;

  const protectedPage = protectedSections.has(event.route.id?.split("/")[1]);
  const onboarding = event.route.id === "/onboarding";
  const mutation = !["GET", "HEAD", "OPTIONS"].includes(event.request.method);
  if (protectedPage || onboarding) {
    if (mutation && event.request.headers.get("origin") !== event.url.origin) {
      return new Response("Forbidden", { status: 403, headers: { "cache-control": "no-store" } });
    }
    if (!session) redirect(303, needsReauthentication ? "/?auth=expired" : "/");
    if (onboarding && session.environment !== "REAL") error(403, "Household onboarding is available in Roomies REAL.");
  }

  if (session?.environment === "REAL" && (protectedPage || onboarding || event.route.id === "/")) {
    event.locals.householdContext = await loadHouseholdContext(event, { onboarding, mutation });
  }

  event.setHeaders({ "cache-control": "private, no-store" });
  return resolve(event);
}
