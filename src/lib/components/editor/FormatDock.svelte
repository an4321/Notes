<script lang="ts">
	import { fly } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import type { FormatAction } from '#lib/markdown.ts';
	import { FormatIcon } from '#lib/icons/index.ts';
	import { FORMAT_GROUPS, type VimBadgeStyle } from './formatConfig.ts';

	interface Props {
		vimEnabled: boolean;
		vimStatus: string;
		vimBadge: VimBadgeStyle;
		onFormat: (action: FormatAction) => void;
	}

	let { vimEnabled, vimStatus, vimBadge, onFormat }: Props = $props();
</script>

<!-- Desktop Floating Bottom Markdown Actions Dock -->
<div
	transition:fly={{ y: 14, duration: 200, easing: cubicOut }}
	class="pointer-events-none absolute inset-x-0 bottom-5 z-20 hidden justify-center px-4 md:flex"
>
	<div
		class="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-2xl border border-[var(--notes-border)] bg-[var(--notes-toolbar)] px-2.5 py-2 shadow-xl shadow-black/10 backdrop-blur-xl dark:shadow-black/50"
		role="toolbar"
		aria-label="Markdown formatting"
	>
		{#if vimEnabled && vimStatus}
			<span
				class="inline-flex h-9.5 min-w-[5.25rem] shrink-0 items-center justify-center rounded-xl border px-3 text-sm font-semibold transition-colors select-none {vimBadge.pillClass}"
				aria-label={`Vim ${vimBadge.label} mode`}
			>
				<span class="leading-none">{vimBadge.label}</span>
			</span>
			<div class="mx-1 h-6 w-px bg-[var(--notes-border)]" aria-hidden="true"></div>
		{/if}

		{#each FORMAT_GROUPS as group, groupIdx (groupIdx)}
			{#if groupIdx > 0}
				<div
					class="mx-1 hidden h-6 w-px bg-[var(--notes-border)] sm:block"
					aria-hidden="true"
				></div>
			{/if}
			{#each group as btn (btn.action)}
				<button
					type="button"
					onmousedown={(e) => {
						e.preventDefault();
						onFormat(btn.action);
					}}
					title={btn.shortcut ? `${btn.title} (${btn.shortcut})` : btn.title}
					aria-label={btn.shortcut ? `${btn.title} (${btn.shortcut})` : btn.title}
					class="group relative flex h-10.5 w-10.5 shrink-0 items-center justify-center rounded-xl text-[var(--notes-text-secondary)] transition hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)] active:scale-95"
				>
					<!-- Floating Hover Tooltip -->
					<span
						class="pointer-events-none absolute bottom-full left-1/2 z-30 mb-2.5 hidden -translate-x-1/2 items-center gap-1.5 rounded-lg border border-[var(--notes-border)] bg-[var(--notes-editor)] px-2.5 py-1 text-xs font-medium whitespace-nowrap text-[var(--notes-text)] shadow-md group-hover:flex group-focus-visible:flex"
					>
						<span>{btn.title}</span>
						{#if btn.shortcut}
							<kbd class="text-[11px] text-[var(--notes-text-muted)]">{btn.shortcut}</kbd>
						{/if}
					</span>

					<FormatIcon action={btn.action} class="h-5.5 w-5.5" />
				</button>
			{/each}
		{/each}
	</div>
</div>
