<script lang="ts">
	import { enhance } from '$app/forms';
	import { onMount } from 'svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let mode = $state<'signin' | 'signup'>('signin');
	let submitting = $state(false);
	let isDark = $state(false);

	$effect(() => {
		if (form?.mode) {
			mode = form.mode;
		}
	});

	onMount(() => {
		isDark = document.documentElement.classList.contains('dark');
	});

	function toggleTheme() {
		const next = !isDark;
		isDark = next;
		document.documentElement.classList.toggle('dark', next);
		try {
			localStorage.setItem('magpie-theme', next ? 'dark' : 'light');
		} catch {
			// ignore storage errors
		}
	}
</script>

<svelte:head>
	<title>{mode === 'signin' ? 'Sign In' : 'Create Account'} — Magpie Notes</title>
</svelte:head>

<div
	class="relative flex min-h-screen flex-col items-center justify-center bg-[var(--notes-sidebar)] px-4 py-12 text-[var(--notes-text)]"
>
	<!-- Theme Toggle -->
	<button
		type="button"
		onclick={toggleTheme}
		class="absolute top-5 right-5 inline-flex items-center gap-2 rounded-full border border-[var(--notes-border)] bg-[var(--notes-editor)] px-3.5 py-1.5 text-xs font-medium text-[var(--notes-text-secondary)] shadow-xs transition hover:text-[var(--notes-text)]"
		aria-label="Toggle color theme"
	>
		{#if isDark}
			<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
				<circle cx="12" cy="12" r="4" />
				<path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
			</svg>
			<span>Light</span>
		{:else}
			<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
				<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
			</svg>
			<span>Dark</span>
		{/if}
	</button>

	<div
		class="w-full max-w-[400px] overflow-hidden rounded-2xl border border-[var(--notes-border)] bg-[var(--notes-editor)] shadow-xl shadow-black/5 dark:shadow-black/35"
	>
		<!-- Apple Notes signature yellow top cap -->
		<div
			class="h-2.5 w-full bg-gradient-to-r from-[#eab308] via-[#f5c231] to-[#d99b00]"
			aria-hidden="true"
		></div>

		<div class="p-7 sm:p-8">
			<!-- Logo & Heading -->
			<div class="mb-6 flex flex-col items-center text-center">
				<div
					class="mb-3.5 flex h-14 w-14 flex-col overflow-hidden rounded-2xl border border-black/10 bg-white shadow-md dark:border-white/10 dark:bg-[#2a2a2e]"
				>
					<div class="h-4 w-full bg-gradient-to-b from-[#facc15] to-[#eab308]"></div>
					<div class="flex flex-1 flex-col justify-center gap-1.5 px-2.5">
						<div class="h-[2px] w-full rounded bg-black/15 dark:bg-white/25"></div>
						<div class="h-[2px] w-4/5 rounded bg-black/15 dark:bg-white/25"></div>
						<div class="h-[2px] w-3/5 rounded bg-black/15 dark:bg-white/25"></div>
					</div>
				</div>
				<h1 class="text-xl font-semibold tracking-tight">Magpie Notes</h1>
				<p class="mt-1 text-sm text-[var(--notes-text-secondary)]">
					{mode === 'signin'
						? 'Sign in to access your folders and Markdown notes'
						: 'Create an account to start taking notes'}
				</p>
			</div>

			<!-- Segmented Control -->
			<div
				class="mb-6 grid grid-cols-2 rounded-lg bg-[var(--notes-surface)] p-1 text-sm font-medium"
				role="tablist"
			>
				<button
					type="button"
					role="tab"
					aria-selected={mode === 'signin'}
					onclick={() => (mode = 'signin')}
					class="rounded-md py-1.5 transition {mode === 'signin'
						? 'bg-[var(--notes-editor)] text-[var(--notes-text)] shadow-xs'
						: 'text-[var(--notes-text-secondary)] hover:text-[var(--notes-text)]'}"
				>
					Sign In
				</button>
				<button
					type="button"
					role="tab"
					aria-selected={mode === 'signup'}
					onclick={() => (mode = 'signup')}
					class="rounded-md py-1.5 transition {mode === 'signup'
						? 'bg-[var(--notes-editor)] text-[var(--notes-text)] shadow-xs'
						: 'text-[var(--notes-text-secondary)] hover:text-[var(--notes-text)]'}"
				>
					Create Account
				</button>
			</div>

			{#if form?.error}
				<div
					role="alert"
					class="mb-4 rounded-lg border border-red-500/25 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-600 dark:text-red-400"
				>
					{form.error}
				</div>
			{/if}

			<form
				method="post"
				action={mode === 'signin' ? '?/signIn' : '?/signUp'}
				use:enhance={() => {
					submitting = true;
					return async ({ update }) => {
						submitting = false;
						await update();
					};
				}}
				class="space-y-4"
			>
				{#if mode === 'signup'}
					<div>
						<label
							for="name"
							class="mb-1.5 block text-xs font-medium text-[var(--notes-text-secondary)]"
						>
							Name
						</label>
						<input
							id="name"
							name="name"
							type="text"
							required
							autocomplete="name"
							value={form && 'name' in form ? (form.name ?? '') : ''}
							placeholder="Alex Morgan"
							class="w-full rounded-lg border border-[var(--notes-border)] bg-[var(--notes-surface)] px-3.5 py-2.5 text-sm text-[var(--notes-text)] placeholder-[var(--notes-text-muted)] transition outline-none focus:border-[var(--notes-accent)] focus:ring-2 focus:ring-[var(--notes-accent)]/25"
						/>
					</div>
				{/if}

				<div>
					<label
						for="email"
						class="mb-1.5 block text-xs font-medium text-[var(--notes-text-secondary)]"
					>
						Email
					</label>
					<input
						id="email"
						name="email"
						type="email"
						required
						autocomplete="email"
						value={form && 'email' in form ? (form.email ?? '') : ''}
						placeholder="you@example.com"
						class="w-full rounded-lg border border-[var(--notes-border)] bg-[var(--notes-surface)] px-3.5 py-2.5 text-sm text-[var(--notes-text)] placeholder-[var(--notes-text-muted)] transition outline-none focus:border-[var(--notes-accent)] focus:ring-2 focus:ring-[var(--notes-accent)]/25"
					/>
				</div>

				<div>
					<label
						for="password"
						class="mb-1.5 block text-xs font-medium text-[var(--notes-text-secondary)]"
					>
						Password
					</label>
					<input
						id="password"
						name="password"
						type="password"
						required
						minlength={mode === 'signup' ? 8 : undefined}
						autocomplete={mode === 'signin' ? 'current-password' : 'new-password'}
						placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter your password'}
						class="w-full rounded-lg border border-[var(--notes-border)] bg-[var(--notes-surface)] px-3.5 py-2.5 text-sm text-[var(--notes-text)] placeholder-[var(--notes-text-muted)] transition outline-none focus:border-[var(--notes-accent)] focus:ring-2 focus:ring-[var(--notes-accent)]/25"
					/>
				</div>

				<button
					type="submit"
					disabled={submitting}
					class="mt-2 w-full rounded-lg bg-[var(--notes-accent)] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[var(--notes-accent-hover)] disabled:opacity-60 dark:text-[#1c1c1e]"
				>
					{#if submitting}
						{mode === 'signin' ? 'Signing in…' : 'Creating account…'}
					{:else}
						{mode === 'signin' ? 'Sign In' : 'Create Account'}
					{/if}
				</button>
			</form>

			{#if data.githubAuthEnabled}
				<div class="my-5 flex items-center gap-3 text-xs text-[var(--notes-text-muted)]">
					<div class="h-px flex-1 bg-[var(--notes-border)]"></div>
					<span>or</span>
					<div class="h-px flex-1 bg-[var(--notes-border)]"></div>
				</div>

				<form method="post" action="?/signInGithub" use:enhance>
					<button
						type="submit"
						class="flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--notes-border)] bg-[var(--notes-surface)] px-4 py-2.5 text-sm font-medium text-[var(--notes-text)] transition hover:bg-[var(--notes-hover)]"
					>
						<svg class="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
							<path
								d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.05 11.05 0 0 1 5.79 0c2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.26 5.67.41.36.78 1.06.78 2.14 0 1.54-.01 2.79-.01 3.17 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"
							/>
						</svg>
						Continue with GitHub
					</button>
				</form>
			{/if}
		</div>
	</div>
</div>
