import { defineEnvVars } from '@sveltejs/kit/env';

const optional = { schema: (value) => value ?? '' };

export const variables = defineEnvVars({
	API_BASE_URL_DEMO: optional,
	API_BASE_URL_REAL: optional,
	DEMO_PASSWORD_HASH: optional,
	AUTH0_DOMAIN: optional,
	AUTH0_CLIENT_ID: optional,
	AUTH0_CLIENT_SECRET: optional,
	AUTH0_AUDIENCE: optional,
	AUTH0_REDIRECT_URI: optional,
	AUTH0_POST_LOGOUT_REDIRECT_URI: optional,
	AUTH_SESSION_SECRET: optional
});
