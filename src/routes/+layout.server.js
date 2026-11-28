export function load({ locals, url }) {
  // Recheck the session when SvelteKit navigates without replacing the root layout.
  void url.href;
  const user = locals.session?.user;
  return {
    user: user ? { name: user.name, email: user.email } : null,
    environment: locals.session?.environment ?? null,
    needsReauthentication: locals.needsReauthentication,
  };
}
