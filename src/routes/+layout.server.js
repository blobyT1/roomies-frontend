import { createHash } from "node:crypto";

export function load({ locals, url }) {
  // Recheck the session when SvelteKit navigates without replacing the root layout.
  void url.href;
  const user = locals.session?.user;
  return {
    user: user ? { name: user.name, email: user.email } : null,
    chatUserKey: typeof user?.sub === "string" ? createHash("sha256").update(user.sub).digest("base64url") : null,
    environment: locals.session?.environment ?? null,
    membership: locals.householdContext?.membership ?? null,
    memberships: locals.householdContext?.memberships.map(({ householdId, householdName }) => ({ householdId, householdName })) ?? [],
    superAdmin: locals.householdContext?.superAdmin ?? false,
    adminContext: locals.householdContext?.superAdmin ? locals.superAdminSelection?.scope ?? null : null,
    needsReauthentication: locals.needsReauthentication,
  };
}
