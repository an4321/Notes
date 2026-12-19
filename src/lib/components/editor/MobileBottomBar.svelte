<script lang="ts">
	import { fly } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import type { EditorMode, NoteDTO } from '#lib/types.ts';
	import type { FormatAction } from '#lib/markdown.ts';
	import {
		CheckIcon,
		ComposeIcon,
		FolderIcon,
		FolderMoveIcon,
		FormatIcon,
		MenuIcon,
		MoreHorizontalIcon,
		PencilIcon,
		PinIcon,
		PlusIcon,
		RestoreIcon,
		ShareIcon,
		TrashIcon
	} from '#lib/icons/index.ts';
	import { FLAT_FORMAT_BUTTONS, type VimBadgeStyle } from './formatConfig.ts';

	interface Props {
		note: NoteDTO | null;
		isTrashed: boolean;
		isViewMode: boolean;
		currentFolderName: string;
		vimEnabled: boolean;
		vimStatus: string;
		vimBadge: VimBadgeStyle;
		actionsOpen: boolean;
		onActionsOpenChange: (open: boolean) => void;
		onOpenMobileSidebar: () => void;
		onOpenMoveModal: () => void;
		onTogglePin: () => void;
		onShare: () => void;
		onDelete: () => void;
		onRestore: () => void;
		onPermanentDelete: () => void;
		onCreateNote: () => void;
		onModeChange: (mode: EditorMode) => void;
		onFormat: (action: FormatAction) => void;
	}

	let {
		note,
		isTrashed,
		isViewMode,
		currentFolderName,
		vimEnabled,
		vimStatus,
		vimBadge,
		actionsOpen,
		onActionsOpenChange,
		onOpenMobileSidebar,
		onOpenMoveModal,
		onTogglePin,
		onShare,
		onDelete,
		onRestore,
		onPermanentDelete,
		onCreateNote,
		onModeChange,
		onFormat
	}: Props = $props();

	let actionsContainerEl: HTMLDivElement | undefined = $state();

	function handleWindowClick(e: MouseEvent) {
		if (actionsOpen && actionsContainerEl && !actionsContainerEl.contains(e.target as Node)) {
			onActionsOpenChange(false);
		}
	}
</script>

<svelte:window onclick={handleWindowClick} />

<!-- Mobile 3-Section Floating Bottom Bar (safe-area aware & lifts above virtual keyboard) -->
<div
	class="pointer-events-none fixed inset-x-0 z-20 flex items-center gap-2 transition-[bottom] duration-100 ease-out md:hidden"
	style="bottom: var(--mobile-bar-bottom); padding-left: calc(0.75rem + env(safe-area-inset-left, 0px)); padding-right: calc(0.75rem + env(safe-area-inset-right, 0px));"
	aria-label="Mobile navigation and note controls"
>
	<!-- Section 1: Menu Button -->
	<button
		type="button"
		onclick={onOpenMobileSidebar}
		aria-label="Open folders and notes menu"
		class="pointer-events-auto flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full border border-[var(--notes-border)] bg-[var(--notes-toolbar)] text-[var(--notes-text)] shadow-lg shadow-black/10 backdrop-blur-xl transition active:scale-95 dark:shadow-black/50"
	>
		<MenuIcon class="h-5.5 w-5.5" />
	</button>

	<!-- Section 2: Center Floating Pill -->
	<div bind:this={actionsContainerEl} class="pointer-events-auto relative min-w-0 flex-1">
		{#if actionsOpen && note && !isTrashed && isViewMode}
			<div
				transition:fly={{ y: 8, duration: 170, easing: cubicOut }}
				class="absolute right-0 bottom-full left-0 z-30 mb-2.5 overflow-hidden rounded-2xl border border-[var(--notes-border)] bg-[var(--notes-editor)] p-1.5 shadow-2xl shadow-black/15 dark:shadow-black/55"
				role="menu"
				aria-label="Note options"
			>
				<button
					type="button"
					role="menuitem"
					onclick={() => {
						onActionsOpenChange(false);
						onOpenMoveModal();
					}}
					class="flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left text-[15px] font-medium text-[var(--notes-text)] transition active:bg-[var(--notes-hover)]"
				>
					<FolderMoveIcon class="h-5 w-5 text-[var(--notes-text-secondary)]" strokeWidth={1.9} />
					<span>Move to Folder</span>
				</button>

				<button
					type="button"
					role="menuitem"
					onclick={() => {
						onActionsOpenChange(false);
						onTogglePin();
					}}
					class="flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left text-[15px] font-medium text-[var(--notes-text)] transition active:bg-[var(--notes-hover)]"
				>
					<PinIcon
						class="h-5 w-5 {note.isPinned
							? 'text-[var(--notes-accent)]'
							: 'text-[var(--notes-text-secondary)]'}"
						strokeWidth={1.9}
						filled={note.isPinned}
					/>
					<span>{note.isPinned ? 'Unpin Note' : 'Pin Note'}</span>
				</button>

				<button
					type="button"
					role="menuitem"
					onclick={() => {
						onActionsOpenChange(false);
						onShare();
					}}
					class="flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left text-[15px] font-medium text-[var(--notes-text)] transition active:bg-[var(--notes-hover)]"
				>
					<ShareIcon class="h-5 w-5 text-[var(--notes-text-secondary)]" strokeWidth={1.9} />
					<span>Share Note</span>
				</button>

				<div class="my-1 h-px bg-[var(--notes-border-subtle)]"></div>

				<button
					type="button"
					role="menuitem"
					onclick={() => {
						onActionsOpenChange(false);
						onDelete();
					}}
					class="flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left text-[15px] font-medium text-[var(--notes-danger)] transition active:bg-[var(--notes-danger-soft)]"
				>
					<TrashIcon class="h-5 w-5" strokeWidth={1.9} />
					<span>Delete Note</span>
				</button>
			</div>
		{/if}

		<div
			class="flex h-[52px] w-full items-center overflow-hidden rounded-full border border-[var(--notes-border)] bg-[var(--notes-toolbar)] shadow-lg shadow-black/10 backdrop-blur-xl dark:shadow-black/50"
		>
			{#if !note}
				<button
					type="button"
					onclick={onCreateNote}
					class="flex h-full w-full items-center justify-center gap-2 px-4 text-[15px] font-semibold text-[var(--notes-accent)]"
				>
					<PlusIcon class="h-5 w-5" />
					<span>New Note</span>
				</button>
			{:else if isTrashed}
				<div class="flex h-full w-full items-center justify-around gap-1 px-2">
					<button
						type="button"
						onclick={onRestore}
						class="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-[var(--notes-accent)] active:bg-[var(--notes-hover)]"
					>
						<RestoreIcon class="h-4.5 w-4.5" />
						<span>Recover</span>
					</button>
					<div class="h-5 w-px bg-[var(--notes-border)]"></div>
					<button
						type="button"
						onclick={onPermanentDelete}
						class="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-[var(--notes-danger)] active:bg-[var(--notes-danger-soft)]"
					>
						<TrashIcon class="h-4.5 w-4.5" strokeWidth={2} />
						<span>Delete</span>
					</button>
				</div>
			{:else if isViewMode}
				<div class="flex h-full w-full items-center justify-between gap-2 pr-1.5 pl-4">
					<div class="flex min-w-0 flex-1 items-center gap-2.5 text-base font-medium text-[var(--notes-text)] select-none">
						<FolderIcon class="h-5.5 w-5.5 shrink-0 text-[var(--notes-accent)]" strokeWidth={2} />
						<span class="truncate">{currentFolderName}</span>
					</div>

					<button
						type="button"
						onclick={() => onActionsOpenChange(!actionsOpen)}
						aria-expanded={actionsOpen}
						aria-haspopup="menu"
						aria-label="Note options"
						class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition active:scale-95 {actionsOpen
							? 'bg-[var(--notes-hover)] text-[var(--notes-accent)]'
							: 'text-[var(--notes-text-secondary)] hover:bg-[var(--notes-hover)]'}"
					>
						<MoreHorizontalIcon class="h-5.5 w-5.5" />
					</button>
				</div>
			{:else}
				<div class="flex h-full w-full items-center">
					{#if vimEnabled && vimStatus}
						<div class="flex shrink-0 items-center pl-2">
							<span
								class="inline-flex h-8.5 min-w-[4.75rem] items-center justify-center rounded-full border px-2.5 text-[13px] font-semibold transition-colors select-none {vimBadge.pillClass}"
								aria-label={`Vim ${vimBadge.label} mode`}
							>
								<span class="leading-none">{vimBadge.label}</span>
							</span>
							<div class="ml-2 h-5 w-px bg-[var(--notes-border)]" aria-hidden="true"></div>
						</div>
					{/if}
					<div
						class="no-scrollbar flex h-full min-w-0 flex-1 items-center gap-0.5 overflow-x-auto px-2"
						role="toolbar"
						aria-label="Mobile Markdown formatting"
					>
						{#each FLAT_FORMAT_BUTTONS as btn (btn.action)}
							<button
								type="button"
								onmousedown={(e) => e.preventDefault()}
								onclick={() => onFormat(btn.action)}
								aria-label={btn.title}
								class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--notes-text-secondary)] transition active:scale-90 active:bg-[var(--notes-hover)] active:text-[var(--notes-text)]"
							>
								<FormatIcon action={btn.action} class="h-5.5 w-5.5" />
							</button>
						{/each}
					</div>
				</div>
			{/if}
		</div>
	</div>

	<!-- Section 3: Check Icon (exit Edit -> View Mode) OR Edit Icon -->
	{#if note && !isTrashed}
		{#if isViewMode}
			<button
				type="button"
				onclick={() => onModeChange('edit')}
				aria-label="Edit note"
				class="pointer-events-auto flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full border border-[var(--notes-border)] bg-[var(--notes-toolbar)] text-[var(--notes-accent)] shadow-lg shadow-black/10 backdrop-blur-xl transition active:scale-95 dark:shadow-black/50"
			>
				<PencilIcon class="h-5.5 w-5.5" />
			</button>
		{:else}
			<button
				type="button"
				onclick={() => onModeChange('view')}
				aria-label="Done editing (open view mode)"
				class="pointer-events-auto flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-[var(--notes-accent)] text-[var(--notes-accent-foreground)] shadow-lg shadow-black/15 transition active:scale-95"
			>
				<CheckIcon class="h-5.5 w-5.5" strokeWidth={2.6} />
			</button>
		{/if}
	{:else}
		<button
			type="button"
			onclick={onCreateNote}
			aria-label="Create new note"
			class="pointer-events-auto flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-[var(--notes-accent)] text-[var(--notes-accent-foreground)] shadow-lg shadow-black/15 transition active:scale-95"
		>
			<ComposeIcon class="h-5.5 w-5.5" strokeWidth={2.2} />
		</button>
	{/if}
</div>
