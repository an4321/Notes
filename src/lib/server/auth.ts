import {
	ORIGIN,
	BETTER_AUTH_SECRET,
	GITHUB_CLIENT_ID,
	GITHUB_CLIENT_SECRET
} from '$app/env/private';
import { dev } from '$app/env';

import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { getRequestEvent } from '$app/server';
import { db } from '#lib/server/db/index.ts';

export const githubAuthEnabled = Boolean(GITHUB_CLIENT_ID && GITHUB_CLIENT_SECRET);

const isLocalOrigin = !ORIGIN || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(ORIGIN);
const trustedOrigins =
	dev || isLocalOrigin
		? Array.from(
				new Set([ORIGIN, 'http://localhost:5173', 'http://localhost:4173'].filter(Boolean))
			)
		: [ORIGIN];

export const auth = betterAuth({
	baseURL: ORIGIN,
	trustedOrigins,
	secret: BETTER_AUTH_SECRET,
	database: drizzleAdapter(db, { provider: 'sqlite' }),
	session: {
		cookieCache: {
			enabled: true,
			maxAge: 5 * 60
		}
	},
	emailAndPassword: { enabled: true },
	...(githubAuthEnabled
		? {
				socialProviders: {
					github: {
						clientId: GITHUB_CLIENT_ID,
						clientSecret: GITHUB_CLIENT_SECRET
					}
				}
			}
		: {}),
	plugins: [
		sveltekitCookies(getRequestEvent) // make sure this is the last plugin in the array
	]
});
