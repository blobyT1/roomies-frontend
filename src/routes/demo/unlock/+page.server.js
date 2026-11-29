import { fail, redirect } from "@sveltejs/kit";
import { DEMO_PASSWORD_HASH } from "$app/env/private";
import { startDemoLogin } from "#lib/server/auth.js";
import { checkDemoPassword } from "#lib/server/demo-password.js";

export function load({ locals }) {
  if (locals.session) redirect(303, "/");
}

export const actions = {
  default: async (event) => {
    if (event.request.headers.get("origin") !== event.url.origin) {
      return fail(403, { error: "Open the Demo entry page again before submitting the password." });
    }
    if (event.locals.session) redirect(303, "/");

    const form = await event.request.formData().catch(() => null);
    const password = form?.get("password");
    if (!password) return fail(400, { error: "Enter the Demo access password." });

    let address = "unknown";
    try {
      address = event.getClientAddress();
    } catch {
      // Use a shared limit if the adapter cannot identify the client.
    }
    const result = await checkDemoPassword(password, DEMO_PASSWORD_HASH, address);
    if (result === "limited") return fail(429, { error: "Too many Demo password attempts. Try again later." });
    if (result === "unavailable") return fail(503, { error: "Roomies Demo is currently unavailable." });
    if (result === "invalid") return fail(400, { error: "The Demo access password is incorrect." });

    await startDemoLogin(event);
  },
};
