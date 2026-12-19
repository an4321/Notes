<script lang="ts">
	import { enhance } from '$app/forms';
	import { onMount } from 'svelte';
	import type { ActionData, PageData } from './$types';
	import { GitHubIcon, MoonIcon, SunIcon } from '#lib/icons/index.ts';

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
		const themeMeta = document.querySelector('meta[name="theme-color"]');
		if (themeMeta) {
			themeMeta.setAttribute('content', next ? '#1e1e20' : '#ffffff');
		}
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
	class="relative flex min-h-dvh flex-col items-center justify-center bg-[var(--notes-sidebar)] px-4 pt-[calc(3rem+env(safe-area-inset-top))] pb-[calc(3rem+env(safe-area-inset-bottom))] text-[var(--notes-text)]"
>
	<!-- Theme Toggle -->
	<button
		type="button"
		onclick={toggleTheme}
		class="absolute top-[calc(1.25rem+env(safe-area-inset-top))] right-[calc(1.25rem+env(safe-area-inset-right))] inline-flex items-center gap-2 rounded-full border border-[var(--notes-border)] bg-[var(--notes-editor)] px-3.5 py-2 text-[13px] font-medium text-[var(--notes-text-secondary)] shadow-xs transition hover:text-[var(--notes-text)]"
		aria-label="Toggle color theme"
	>
		{#if isDark}
			<SunIcon class="h-4 w-4" />
			<span>Light</span>
		{:else}
			<MoonIcon class="h-4 w-4" />
			<span>Dark</span>
		{/if}
	</button>

	<div
		class="w-full max-w-[400px] overflow-hidden rounded-2xl border border-[var(--notes-border)] bg-[var(--notes-editor)] shadow-xl shadow-black/5 dark:shadow-black/35"
	>
		<!-- Signature accent top cap -->
		<div
			class="h-2.5 w-full bg-gradient-to-r from-[var(--notes-accent-brand-to)] via-[var(--notes-accent-brand-from)] to-[var(--notes-accent)]"
			aria-hidden="true"
		></div>

		<div class="p-7 sm:p-8">
			<!-- Logo & Heading -->
			<div class="mb-6 flex flex-col items-center text-center">
				<div
					class="mb-3.5 flex h-14 w-14 flex-col overflow-hidden rounded-2xl border border-black/10 bg-white shadow-md dark:border-white/10 dark:bg-[#2a2a2e]"
				>
					<div
						class="h-4 w-full bg-gradient-to-b from-[var(--notes-accent-brand-from)] to-[var(--notes-accent-brand-to)]"
					></div>
					<div class="flex flex-1 flex-col justify-center gap-1.5 px-2.5">
						<div class="h-[2px] w-full rounded bg-black/15 dark:bg-white/25"></div>
						<div class="h-[2px] w-4/5 rounded bg-black/15 dark:bg-white/25"></div>
						<div class="h-[2px] w-3/5 rounded bg-black/15 dark:bg-white/25"></div>
					</div>
				</div>
				<h1 class="text-2xl font-semibold tracking-tight">Magpie Notes</h1>
				<p class="mt-1 text-[15px] text-[var(--notes-text-secondary)]">
					{mode === 'signin'
						? 'Sign in to access your folders and Markdown notes'
						: 'Create an account to start taking notes'}
				</p>
			</div>

			<!-- Segmented Control -->
			<div
				class="mb-6 grid grid-cols-2 rounded-lg bg-[var(--notes-surface)] p-1 text-[15px] font-medium"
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
					class="mb-4 rounded-lg border border-[var(--notes-danger)]/25 bg-[var(--notes-danger-soft)] px-3.5 py-2.5 text-sm text-[var(--notes-danger)]"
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
							class="mb-1.5 block text-[13px] font-medium text-[var(--notes-text-secondary)]"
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
							class="w-full rounded-lg border border-[var(--notes-border)] bg-[var(--notes-surface)] px-3.5 py-2.5 text-base text-[var(--notes-text)] placeholder-[var(--notes-text-muted)] transition outline-none focus:border-[var(--notes-accent)] focus:ring-2 focus:ring-[var(--notes-accent)]/25"
						/>
					</div>
				{/if}

				<div>
					<label
						for="email"
						class="mb-1.5 block text-[13px] font-medium text-[var(--notes-text-secondary)]"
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
						class="w-full rounded-lg border border-[var(--notes-border)] bg-[var(--notes-surface)] px-3.5 py-2.5 text-base text-[var(--notes-text)] placeholder-[var(--notes-text-muted)] transition outline-none focus:border-[var(--notes-accent)] focus:ring-2 focus:ring-[var(--notes-accent)]/25"
					/>
				</div>

				<div>
					<label
						for="password"
						class="mb-1.5 block text-[13px] font-medium text-[var(--notes-text-secondary)]"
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
						class="w-full rounded-lg border border-[var(--notes-border)] bg-[var(--notes-surface)] px-3.5 py-2.5 text-base text-[var(--notes-text)] placeholder-[var(--notes-text-muted)] transition outline-none focus:border-[var(--notes-accent)] focus:ring-2 focus:ring-[var(--notes-accent)]/25"
					/>
				</div>

				<button
					type="submit"
					disabled={submitting}
					class="mt-2 w-full rounded-lg bg-[var(--notes-accent)] px-4 py-2.5 text-[15px] font-semibold text-[var(--notes-accent-foreground)] shadow-xs transition hover:bg-[var(--notes-accent-hover)] disabled:opacity-60"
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
						class="flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--notes-border)] bg-[var(--notes-surface)] px-4 py-2.5 text-[15px] font-medium text-[var(--notes-text)] transition hover:bg-[var(--notes-hover)]"
					>
						<GitHubIcon class="h-4.5 w-4.5" />
						Continue with GitHub
					</button>
				</form>
			{/if}
		</div>
	</div>
</div>
