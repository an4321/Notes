<script lang="ts">
	import { onMount } from 'svelte';
	import { fade } from 'svelte/transition';

	const SPLASH_SESSION_KEY = 'magpie-pwa-splashed';

	let visible = $state(false);

	onMount(() => {
		let timer: ReturnType<typeof setTimeout> | null = null;

		try {
			const isStandalone =
				window.matchMedia('(display-mode: standalone)').matches ||
				window.matchMedia('(display-mode: window-controls-overlay)').matches ||
				(window.navigator as Navigator & { standalone?: boolean }).standalone === true;

			if (!isStandalone) return;
			if (sessionStorage.getItem(SPLASH_SESSION_KEY) === '1') return;

			sessionStorage.setItem(SPLASH_SESSION_KEY, '1');

			const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
			if (reducedMotion) return;

			visible = true;
			timer = setTimeout(() => {
				visible = false;
			}, 650);
		} catch {
			visible = false;
		}

		return () => {
			if (timer) clearTimeout(timer);
		};
	});
</script>

{#if visible}
	<div
		out:fade={{ duration: 220 }}
		role="status"
		aria-label="Launching Magpie Notes"
		class="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[var(--notes-editor)] text-[var(--notes-text)] select-none"
	>
		<div
			class="mb-4 flex h-16 w-16 flex-col overflow-hidden rounded-[18px] border border-black/10 bg-white shadow-xl shadow-black/10 dark:border-white/10 dark:bg-[#2a2a2e] dark:shadow-black/50"
		>
			<div
				class="h-5 w-full bg-gradient-to-b from-[var(--notes-accent-brand-from)] to-[var(--notes-accent-brand-to)]"
			></div>
			<div class="flex flex-1 flex-col justify-center gap-1.5 px-3">
				<div class="h-[2.5px] w-full rounded-full bg-black/20 dark:bg-white/25"></div>
				<div class="h-[2.5px] w-4/5 rounded-full bg-black/18 dark:bg-white/22"></div>
				<div class="h-[2.5px] w-3/5 rounded-full bg-black/15 dark:bg-white/18"></div>
			</div>
		</div>

		<span class="text-lg font-semibold tracking-tight text-[var(--notes-text)]">Magpie Notes</span>
		<div class="mt-4 h-1 w-24 overflow-hidden rounded-full bg-[var(--notes-surface)]">
			<div class="magpie-splash-bar h-full w-1/2 rounded-full bg-[var(--notes-accent)]"></div>
		</div>
	</div>
{/if}

<style>
	.magpie-splash-bar {
		animation: magpie-splash-slide 0.9s ease-in-out infinite;
	}

	@keyframes magpie-splash-slide {
		0% {
			transform: translateX(-100%);
		}
		100% {
			transform: translateX(220%);
		}
	}
</style>
