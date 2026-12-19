import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { createAuth } from '#lib/server/auth.ts';
import { listUserWorkspace } from '#lib/server/notes.ts';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) {
		redirect(302, '/login');
	}

	const { folders, notes } = await listUserWorkspace(locals.user.id);

	return {
		user: {
			id: locals.user.id,
			name: locals.user.name,
			email: locals.user.email,
			image: locals.user.image ?? null
		},
		folders,
		notes
	};
};

export const actions: Actions = {
	signOut: async ({ locals, request, url }) => {
		const auth = locals.auth ?? createAuth(url.origin);
		await auth.api.signOut({
			headers: request.headers
		});
		redirect(302, '/login');
	}
};
