import { startLogin } from "#lib/server/auth.js";

export const GET = (event) => startLogin(event, true);
