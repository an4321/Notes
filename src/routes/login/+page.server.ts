import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { createAuth, isGithubAuthEnabled } from '#lib/server/auth.ts';
import { APIError } from 'better-auth/api';

export const load: PageServerLoad = ({ locals }) => {
	if (locals.user) {
		redirect(302, '/');
	}

	return {
		githubAuthEnabled: isGithubAuthEnabled()
	};
};

export const actions: Actions = {
	signIn: async ({ locals, request, url }) => {
		const formData = await request.formData();
		const email = String(formData.get('email') ?? '').trim();
		const password = String(formData.get('password') ?? '');

		if (!email || !password) {
			return fail(400, {
				mode: 'signin' as const,
				email,
				error: 'Please enter both your email and password.'
			});
		}

		try {
			const auth = locals.auth ?? createAuth(url.origin);
			await auth.api.signInEmail({
				body: { email, password },
				headers: request.headers
			});
		} catch (err) {
			const message =
				err instanceof APIError ? err.message : 'Invalid email or password. Please try again.';
			return fail(400, {
				mode: 'signin' as const,
				email,
				error: message
			});
		}

		redirect(302, '/');
	},

	signUp: async ({ locals, request, url }) => {
		const formData = await request.formData();
		const name = String(formData.get('name') ?? '').trim();
		const email = String(formData.get('email') ?? '').trim();
		const password = String(formData.get('password') ?? '');

		if (!name || !email || !password) {
			return fail(400, {
				mode: 'signup' as const,
				name,
				email,
				error: 'Please fill out your name, email, and password.'
			});
		}

		if (password.length < 8) {
			return fail(400, {
				mode: 'signup' as const,
				name,
				email,
				error: 'Password must be at least 8 characters long.'
			});
		}

		try {
			const auth = locals.auth ?? createAuth(url.origin);
			await auth.api.signUpEmail({
				body: { name, email, password },
				headers: request.headers
			});
		} catch (err) {
			const message =
				err instanceof APIError
					? err.message
					: 'Could not create your account. That email may already be registered.';
			return fail(400, {
				mode: 'signup' as const,
				name,
				email,
				error: message
			});
		}

		redirect(302, '/');
	},

	signInGithub: async ({ locals, request, url }) => {
		if (!isGithubAuthEnabled()) {
			return fail(400, {
				mode: 'signin' as const,
				error: 'GitHub sign-in is not configured.'
			});
		}

		const auth = locals.auth ?? createAuth(url.origin);
		const result = await auth.api.signInSocial({
			body: {
				provider: 'github',
				callbackURL: '/'
			},
			headers: request.headers
		});

		if (result.url) {
			redirect(302, result.url);
		}

		return fail(400, {
			mode: 'signin' as const,
			error: 'Could not start GitHub sign-in.'
		});
	}
};
