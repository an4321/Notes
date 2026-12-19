<script lang="ts">
	import { fly } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import type { EditorMode, NoteDTO } from '#lib/types.ts';
	import type { FormatAction } from '#lib/markdown.ts';
	import {
		CheckIcon,
		FolderMoveIcon,
		FormatIcon,
		MoreHorizontalIcon,
		PinIcon,
		ShareIcon,
		TrashIcon
	} from '#lib/icons/index.ts';
	import { FORMAT_GROUPS, type VimBadgeStyle } from './formatConfig.ts';

	interface Props {
		note: NoteDTO;
		vimEnabled: boolean;
		vimStatus: string;
		vimBadge: VimBadgeStyle;
		onModeChange: (mode: EditorMode) => void;
		onFormat: (action: FormatAction) => void;
		onOpenMoveModal: () => void;
		onTogglePin: () => void;
		onShare: () => void;
		onDelete: () => void;
	}

	let {
		note,
		vimEnabled,
		vimStatus,
		vimBadge,
		onModeChange,
		onFormat,
		onOpenMoveModal,
		onTogglePin,
		onShare,
		onDelete
	}: Props = $props();

	let optionsOpen = $state(false);
	let optionsContainerEl: HTMLDivElement | undefined = $state();

	$effect(() => {
		void note.id;
		optionsOpen = false;
	});

	function handleWindowClick(e: MouseEvent) {
		if (optionsOpen && optionsContainerEl && !optionsContainerEl.contains(e.target as Node)) {
			optionsOpen = false;
		}
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (optionsOpen && e.key === 'Escape') {
			optionsOpen = false;
		}
	}
</script>

<svelte:window onclick={handleWindowClick} onkeydown={handleWindowKeydown} />

<!-- Desktop Floating Bottom Dock (Check/Edit on left, Markdown actions in center, Options menu on right) -->
<div
	transition:fly={{ y: 14, duration: 200, easing: cubicOut }}
	class="pointer-events-none absolute inset-x-0 bottom-4 z-20 hidden justify-center px-4 md:flex"
>
	<div
		class="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-0.5 rounded-xl border border-[var(--notes-border)] bg-[var(--notes-toolbar)] px-1.5 py-1 shadow-xl shadow-black/10 backdrop-blur-xl dark:shadow-black/50"
		role="toolbar"
		aria-label="Note actions and formatting"
	>
		<!-- Front: Done (Check) button to open View mode -->
		<button
			type="button"
			onmousedown={(e) => {
				e.preventDefault();
				onModeChange('view');
			}}
			title="Done — Open view mode"
			aria-label="Done editing (open view mode)"
			class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--notes-accent)] text-[var(--notes-accent-foreground)] shadow-xs transition hover:bg-[var(--notes-accent-hover)] active:scale-95"
		>
			<CheckIcon class="h-4.5 w-4.5" strokeWidth={2.6} />
		</button>

		<div class="mx-1 h-4.5 w-px bg-[var(--notes-border)]" aria-hidden="true"></div>

		{#if vimEnabled && vimStatus}
			<span
				class="inline-flex h-8 min-w-[4.5rem] shrink-0 items-center justify-center rounded-lg border px-2.5 text-xs font-semibold transition-colors select-none {vimBadge.pillClass}"
				aria-label={`Vim ${vimBadge.label} mode`}
			>
				<span class="leading-none">{vimBadge.label}</span>
			</span>
			<div class="mx-1 h-4.5 w-px bg-[var(--notes-border)]" aria-hidden="true"></div>
		{/if}

		{#each FORMAT_GROUPS as group, groupIdx (groupIdx)}
			{#if groupIdx > 0}
				<div
					class="mx-1 hidden h-4.5 w-px bg-[var(--notes-border)] sm:block"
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
					class="group relative flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-lg text-[var(--notes-text-secondary)] transition hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)] active:scale-95"
				>
					<!-- Floating Hover Tooltip -->
					<span
						class="pointer-events-none absolute bottom-full left-1/2 z-30 mb-2 hidden -translate-x-1/2 items-center gap-1.5 rounded-lg border border-[var(--notes-border)] bg-[var(--notes-editor)] px-2.5 py-1 text-xs font-medium whitespace-nowrap text-[var(--notes-text)] shadow-md group-hover:flex group-focus-visible:flex"
					>
						<span>{btn.title}</span>
						{#if btn.shortcut}
							<kbd class="text-[11px] text-[var(--notes-text-muted)]">{btn.shortcut}</kbd>
						{/if}
					</span>

					<FormatIcon action={btn.action} class="h-4.5 w-4.5" />
				</button>
			{/each}
		{/each}

		<!-- Far Right: Note Options Menu -->
		<div class="mx-1 h-4.5 w-px bg-[var(--notes-border)]" aria-hidden="true"></div>

		<div bind:this={optionsContainerEl} class="relative shrink-0">
			{#if optionsOpen}
				<div
					transition:fly={{ y: 6, duration: 150, easing: cubicOut }}
					role="menu"
					aria-label="Note options"
					class="absolute right-0 bottom-full z-30 mb-2.5 w-48 overflow-hidden rounded-xl border border-[var(--notes-border)] bg-[var(--notes-editor)] p-1.5 shadow-2xl shadow-black/15 dark:shadow-black/55"
				>
					<button
						type="button"
						role="menuitem"
						onclick={() => {
							optionsOpen = false;
							onOpenMoveModal();
						}}
						class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13.5px] font-medium text-[var(--notes-text)] transition hover:bg-[var(--notes-hover)]"
					>
						<FolderMoveIcon class="h-4 w-4 shrink-0 text-[var(--notes-text-secondary)]" />
						<span>Move to Folder</span>
					</button>

					<button
						type="button"
						role="menuitem"
						onclick={() => {
							optionsOpen = false;
							onTogglePin();
						}}
						class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13.5px] font-medium text-[var(--notes-text)] transition hover:bg-[var(--notes-hover)]"
					>
						<PinIcon
							class="h-4 w-4 shrink-0 {note.isPinned
								? 'text-[var(--notes-accent)]'
								: 'text-[var(--notes-text-secondary)]'}"
							strokeWidth={2}
							filled={note.isPinned}
						/>
						<span>{note.isPinned ? 'Unpin Note' : 'Pin Note'}</span>
					</button>

					<button
						type="button"
						role="menuitem"
						onclick={() => {
							optionsOpen = false;
							onShare();
						}}
						class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13.5px] font-medium text-[var(--notes-text)] transition hover:bg-[var(--notes-hover)]"
					>
						<ShareIcon class="h-4 w-4 shrink-0 text-[var(--notes-text-secondary)]" />
						<span>Export Markdown</span>
					</button>

					<div class="my-1 h-px bg-[var(--notes-border-subtle)]"></div>

					<button
						type="button"
						role="menuitem"
						onclick={() => {
							optionsOpen = false;
							onDelete();
						}}
						class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13.5px] font-medium text-[var(--notes-danger)] transition hover:bg-[var(--notes-danger-soft)]"
					>
						<TrashIcon class="h-4 w-4 shrink-0" strokeWidth={2} />
						<span>Delete Note</span>
					</button>
				</div>
			{/if}

			<button
				type="button"
				onclick={() => (optionsOpen = !optionsOpen)}
				title="Note options"
				aria-label="Note options"
				aria-haspopup="menu"
				aria-expanded={optionsOpen}
				class="flex h-8.5 w-8.5 items-center justify-center rounded-lg transition active:scale-95 {optionsOpen
					? 'bg-[var(--notes-hover)] text-[var(--notes-text)]'
					: 'text-[var(--notes-text-secondary)] hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)]'}"
			>
				<MoreHorizontalIcon class="h-4.5 w-4.5" />
			</button>
		</div>
	</div>
</div>
