import { error, json, redirect } from "@sveltejs/kit";
import { getAuthSettings } from "#lib/server/auth-config.js";
import { loadSession, loadSuperAdminSelection } from "#lib/server/auth-cookies.js";
import { loadHouseholdContext } from "#lib/server/household-context.js";

const protectedSections = new Set(["chores", "shopping", "finances", "members", "household", "roomie-score", "weather"]);

export async function handle({ event, resolve }) {
  const settings = getAuthSettings();
  const { session, needsReauthentication } = await loadSession(event, settings);
  event.locals.session = session;
  event.locals.needsReauthentication = needsReauthentication;
  const selection = await loadSuperAdminSelection(event, settings, session);
  event.locals.superAdminSelection = selection;

  const protectedPage = protectedSections.has(event.route.id?.split("/")[1]);
  const onboarding = event.route.id === "/onboarding";
  const adminPage = event.route.id === "/super-admin";
  const aiRequest = event.route.id?.startsWith("/api/ai/");
  const mutation = !["GET", "HEAD", "OPTIONS"].includes(event.request.method);
  if (protectedPage || onboarding || adminPage) {
    if (mutation && event.request.headers.get("origin") !== event.url.origin) {
      return new Response("Forbidden", { status: 403, headers: { "cache-control": "no-store" } });
    }
    if (!session) redirect(303, needsReauthentication ? "/?auth=expired" : "/");
    if (onboarding && session.environment !== "REAL") error(403, "Household onboarding is available in Roomies REAL.");
    if (adminPage && session.environment !== "REAL") error(403, "Super-Admin ist nur in Roomies REAL verfügbar.");
  }

  const changedContext = "Der Super-Admin-Kontext hat sich geändert. Lade die Seite neu.";
  if (mutation && (protectedPage || aiRequest)
    && event.url.searchParams.get("adminContext") !== (selection?.scope ?? null)) {
    if (aiRequest) return json({ error: changedContext }, { status: 409, headers: { "cache-control": "no-store" } });
    error(409, changedContext);
  }
  if (onboarding && selection) {
    if (mutation) error(409, "Beende den Super-Admin-Modus, um deine Mitgliedschaften zu verwalten.");
    redirect(303, "/super-admin");
  }

  if (session?.environment === "REAL" && (protectedPage || onboarding || event.route.id === "/")) {
    event.locals.householdContext = await loadHouseholdContext(event, { onboarding, mutation });
  }

  event.setHeaders({ "cache-control": "private, no-store" });
  return resolve(event);
}
