import type { User, Session } from 'better-auth';
import type { AppAuth } from '#lib/server/auth.ts';

// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		interface Locals {
			auth?: AppAuth;
			user?: User;
			session?: Session;
		}
	}
}

export {};
