import type { Handle } from '@sveltejs/kit/hooks';
import { building } from '$app/env';
import { auth } from '#lib/server/auth.ts';
import { svelteKitHandler } from 'better-auth/svelte-kit';

const PWA_STATIC_PREFIXES = ['/icons/', '/splash/'];
const PWA_STATIC_PATHS = new Set([
	'/manifest.webmanifest',
	'/service-worker.js',
	'/offline.html',
	'/robots.txt'
]);

const handleBetterAuth: Handle = async ({ event, resolve }) => {
	const pathname = event.url.pathname;
	if (
		PWA_STATIC_PATHS.has(pathname) ||
		PWA_STATIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))
	) {
		return resolve(event);
	}

	// Better Auth handles its own session/cookie lifecycle under /api/auth/*
	if (pathname.startsWith('/api/auth/')) {
		return svelteKitHandler({ event, resolve, auth, building });
	}

	const session = await auth.api.getSession({ headers: event.request.headers });

	if (session) {
		event.locals.session = session.session;
		event.locals.user = session.user;
	}

	return svelteKitHandler({ event, resolve, auth, building });
};

export const handle: Handle = handleBetterAuth;
