<script lang="ts">
	import { tick } from 'svelte';
	import { fade, scale } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';

	export interface ConfirmModalConfig {
		title: string;
		description: string;
		confirmLabel: string;
		destructive?: boolean;
		onConfirm: () => Promise<void>;
	}

	interface Props {
		modal: ConfirmModalConfig | null;
		onClose: () => void;
	}

	let { modal, onClose }: Props = $props();
	let busy = $state(false);
	let cancelBtnEl: HTMLButtonElement | undefined = $state();

	$effect(() => {
		if (modal) {
			void tick().then(() => {
				cancelBtnEl?.focus();
			});
		}
	});
</script>

<svelte:window
	onkeydown={(e) => {
		if (modal && !busy && e.key === 'Escape') {
			e.preventDefault();
			onClose();
		}
	}}
/>

{#if modal}
	<div
		transition:fade={{ duration: 150 }}
		class="fixed inset-0 z-50 flex items-center justify-center p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="confirm-dialog-title"
		tabindex="-1"
	>
		<button
			type="button"
			disabled={busy}
			onclick={onClose}
			aria-label="Close confirmation dialog"
			tabindex="-1"
			class="fixed inset-0 bg-black/45 backdrop-blur-[2px]"
		></button>
		<div
			transition:scale={{ start: 0.95, duration: 180, easing: cubicOut }}
			class="relative z-10 w-full max-w-sm rounded-2xl border border-[var(--notes-border)] bg-[var(--notes-editor)] p-5 shadow-2xl"
		>
			<h3 id="confirm-dialog-title" class="text-lg font-semibold text-[var(--notes-text)]">
				{modal.title}
			</h3>
			<p class="mt-2 text-[15px] leading-relaxed text-[var(--notes-text-secondary)]">
				{modal.description}
			</p>
			<div class="mt-5 flex justify-end gap-2">
				<button
					bind:this={cancelBtnEl}
					type="button"
					disabled={busy}
					onclick={onClose}
					class="rounded-lg border border-[var(--notes-border)] bg-[var(--notes-surface)] px-4 py-2 text-sm font-medium text-[var(--notes-text)] transition hover:bg-[var(--notes-hover)]"
				>
					Cancel
				</button>
				<button
					type="button"
					disabled={busy}
					onclick={async () => {
						if (!modal) return;
						busy = true;
						try {
							await modal.onConfirm();
							onClose();
						} finally {
							busy = false;
						}
					}}
					class="rounded-lg px-4 py-2 text-sm font-semibold transition disabled:opacity-50 {modal.destructive
						? 'bg-[var(--notes-danger-solid)] text-white hover:bg-[var(--notes-danger-solid-hover)]'
						: 'bg-[var(--notes-accent)] text-[var(--notes-accent-foreground)] hover:bg-[var(--notes-accent-hover)]'}"
				>
					{busy ? 'Working…' : modal.confirmLabel}
				</button>
			</div>
		</div>
	</div>
{/if}
