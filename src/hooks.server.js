import { redirect } from "@sveltejs/kit";
import { getAuthSettings } from "#lib/server/auth-config.js";
import { loadSession } from "#lib/server/auth-cookies.js";

const protectedSections = new Set(["chores", "shopping", "finances", "members", "household"]);

export async function handle({ event, resolve }) {
  const { session, needsReauthentication } = await loadSession(event, getAuthSettings());
  event.locals.session = session;
  event.locals.needsReauthentication = needsReauthentication;

  if (protectedSections.has(event.route.id?.split("/")[1])) {
    const safeMethod = ["GET", "HEAD", "OPTIONS"].includes(event.request.method);
    if (!safeMethod && event.request.headers.get("origin") !== event.url.origin) {
      return new Response("Forbidden", { status: 403, headers: { "cache-control": "no-store" } });
    }
    if (!session) redirect(303, needsReauthentication ? "/?auth=expired" : "/");
  }

  event.setHeaders({ "cache-control": "private, no-store" });
  return resolve(event);
}
