<script lang="ts">
	import { enhance } from '$app/forms';
	import { fly, slide } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import type { FolderDTO, NoteDTO, ThemePreference, UserSummary } from '#lib/types.ts';
	import { daysRemainingInTrash } from '#lib/dates.ts';
	import {
		ChevronRightIcon,
		ChevronUpIcon,
		CloseIcon,
		ComposeIcon,
		FolderPlusIcon,
		RestoreIcon,
		SearchIcon,
		SignOutIcon,
		TrashIcon
	} from '#lib/icons/index.ts';
	import FolderTreeItem from './FolderTreeItem.svelte';

	interface Props {
		user: UserSummary;
		folders: FolderDTO[];
		activeNotes: NoteDTO[];
		trashedNotes: NoteDTO[];
		folderNoteCounts: Map<string, number>;
		activeFolderId: string | null;
		selectedNoteId: string | null;
		expandedIds: Set<string>;
		themePreference: ThemePreference;
		vimEnabled: boolean;
		fullWidth?: boolean;
		safeArea?: boolean;
		onClose?: () => void;
		onOpenSearch: () => void;
		onToggleExpand: (folderId: string) => void;
		onSelectNote: (noteId: string) => void;
		onCreateNote: (folderId?: string | null) => void;
		onCreateFolder: (name: string, parentId: string | null) => Promise<void>;
		onRenameFolder: (folderId: string, newName: string) => Promise<void>;
		onDeleteFolder: (folder: FolderDTO) => void;
		onTogglePinNote: (note: NoteDTO) => void;
		onDeleteNote: (note: NoteDTO) => void;
		onRestoreNote: (note: NoteDTO) => void;
		onPermanentDeleteNote: (note: NoteDTO) => void;
		onEmptyTrash: () => void;
		onChangeTheme: (pref: ThemePreference) => void;
		onToggleVim: () => void;
	}

	let {
		user,
		folders,
		activeNotes,
		trashedNotes,
		folderNoteCounts,
		activeFolderId,
		selectedNoteId,
		expandedIds,
		themePreference,
		vimEnabled,
		fullWidth = false,
		safeArea = true,
		onClose,
		onOpenSearch,
		onToggleExpand,
		onSelectNote,
		onCreateNote,
		onCreateFolder,
		onRenameFolder,
		onDeleteFolder,
		onTogglePinNote,
		onDeleteNote,
		onRestoreNote,
		onPermanentDeleteNote,
		onEmptyTrash,
		onChangeTheme,
		onToggleVim
	}: Props = $props();

	let creatingFolder = $state(false);
	let newFolderParentId = $state<string | null>(null);
	let newFolderName = $state('');
	let newFolderInput: HTMLInputElement | undefined = $state();
	let creatingBusy = $state(false);

	let trashExpanded = $state(false);
	let userMenuOpen = $state(false);
	let userSectionEl: HTMLDivElement | undefined = $state();

	let defaultFolderId = $derived(folders.find((f) => f.isDefault)?.id ?? null);

	let childrenMap = $derived.by(() => {
		const map = new Map<string | null, FolderDTO[]>();
		const folderIds = new Set(folders.map((f) => f.id));
		for (const f of folders) {
			const parentKey = f.parentId && folderIds.has(f.parentId) ? f.parentId : null;
			const list = map.get(parentKey) ?? [];
			list.push(f);
			map.set(parentKey, list);
		}
		return map;
	});

	let rootFolders = $derived(childrenMap.get(null) ?? []);

	// Group active notes directly by their folderId (falling back to default folder if orphan)
	let notesByFolderMap = $derived.by(() => {
		const map = new Map<string, NoteDTO[]>();
		const folderIdSet = new Set(folders.map((f) => f.id));
		const sorted = [...activeNotes].sort((a, b) => {
			if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
			return b.updatedAt - a.updatedAt;
		});
		for (const n of sorted) {
			const targetId = n.folderId && folderIdSet.has(n.folderId) ? n.folderId : defaultFolderId;
			if (!targetId) continue;
			const list = map.get(targetId) ?? [];
			list.push(n);
			map.set(targetId, list);
		}
		return map;
	});

	let parentFolderName = $derived.by(() => {
		if (!newFolderParentId) return null;
		return folders.find((f) => f.id === newFolderParentId)?.name ?? null;
	});

	let userInitials = $derived.by(() => {
		const parts = user.name.trim().split(/\s+/).filter(Boolean);
		if (parts.length === 0) return user.email.slice(0, 2).toUpperCase();
		if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
		return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
	});

	function openCreateFolder(parentId: string | null = null) {
		newFolderParentId = parentId;
		newFolderName = '';
		creatingFolder = true;
		queueMicrotask(() => {
			newFolderInput?.focus();
		});
	}

	async function submitNewFolder(e?: Event) {
		e?.preventDefault();
		const trimmed = newFolderName.trim();
		if (!trimmed || creatingBusy) return;
		creatingBusy = true;
		try {
			await onCreateFolder(trimmed, newFolderParentId);
			creatingFolder = false;
			newFolderName = '';
			newFolderParentId = null;
		} finally {
			creatingBusy = false;
		}
	}

	function handleWindowClick(e: MouseEvent) {
		if (userMenuOpen && userSectionEl && !userSectionEl.contains(e.target as Node)) {
			userMenuOpen = false;
		}
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (userMenuOpen && e.key === 'Escape') {
			userMenuOpen = false;
		}
	}
</script>

<svelte:window onclick={handleWindowClick} onkeydown={handleWindowKeydown} />

<aside
	class="flex h-full shrink-0 flex-col bg-[var(--notes-sidebar)] select-none {fullWidth
		? 'w-full'
		: 'w-72 border-r border-[var(--notes-border)] lg:w-80'} {safeArea
		? fullWidth
			? 'pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]'
			: 'pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]'
		: ''}"
	aria-label="Workspace sidebar"
>
	<!-- Top Brand Header + Quick Create Actions -->
	<div class="flex h-14 shrink-0 items-center justify-between gap-2 px-4 md:px-3.5">
		<div class="flex items-center gap-2.5">
			<div
				class="flex h-7 w-7 flex-col overflow-hidden rounded-lg border border-black/10 bg-white shadow-2xs dark:border-white/10 dark:bg-[#2a2a2e]"
			>
				<div class="h-2.5 w-full bg-gradient-to-b from-[#facc15] to-[#eab308]"></div>
				<div class="flex flex-1 flex-col justify-center gap-0.5 px-1">
					<div class="h-[1.5px] w-full rounded bg-black/20 dark:bg-white/30"></div>
					<div class="h-[1.5px] w-2/3 rounded bg-black/20 dark:bg-white/30"></div>
				</div>
			</div>
			<span class="text-lg font-semibold tracking-tight text-[var(--notes-text)] md:text-base">Magpie</span>
		</div>

		<div class="flex items-center gap-1 md:gap-0.5">
			<button
				type="button"
				onclick={() => openCreateFolder(null)}
				title="New Folder"
				aria-label="New Folder"
				class="rounded-lg p-2 text-[var(--notes-text-secondary)] transition hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)] md:p-1.5"
			>
				<FolderPlusIcon class="h-5 w-5 md:h-4.5 md:w-4.5" />
			</button>
			<button
				type="button"
				onclick={() => onCreateNote(activeFolderId)}
				title="New Note"
				aria-label="Create new note"
				class="rounded-lg p-2 text-[var(--notes-accent)] transition hover:bg-[var(--notes-hover)] md:p-1.5"
			>
				<ComposeIcon class="h-5 w-5 md:h-4.5 md:w-4.5" />
			</button>
			{#if onClose}
				<div class="mx-1 h-5 w-px bg-[var(--notes-border)] md:h-4" aria-hidden="true"></div>
				<button
					type="button"
					onclick={onClose}
					title="Close"
					aria-label="Close folders menu"
					class="rounded-lg p-2 text-[var(--notes-text-secondary)] transition hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)] md:p-1.5"
				>
					<CloseIcon class="h-5.5 w-5.5 md:h-5 md:w-5" />
				</button>
			{/if}
		</div>
	</div>

	<!-- Search Trigger Button (opens centered Cmd+K modal) -->
	<div class="shrink-0 px-4 pb-3 md:px-3 md:pb-2.5">
		<button
			type="button"
			onclick={onOpenSearch}
			aria-label="Search notes"
			class="flex w-full items-center gap-2.5 rounded-xl border border-transparent bg-black/[0.045] px-3.5 py-2.5 text-left text-base text-[var(--notes-text-muted)] transition hover:bg-black/[0.07] hover:text-[var(--notes-text-secondary)] md:gap-2 md:rounded-lg md:px-3 md:py-2 md:text-sm dark:bg-white/[0.06] dark:hover:bg-white/[0.09]"
		>
			<SearchIcon class="h-4.5 w-4.5 shrink-0 md:h-4 md:w-4" />
			<span class="min-w-0 flex-1 truncate">Search notes</span>
			<kbd
				class="hidden rounded border border-[var(--notes-border)] bg-[var(--notes-editor)]/70 px-1.5 py-0.5 font-sans text-[11px] font-medium text-[var(--notes-text-muted)] md:inline-block"
			>
				⌘K
			</kbd>
		</button>
	</div>

	<!-- Scrollable Content: Folders-with-Notes + Recently Deleted -->
	<div class="flex-1 overflow-y-auto px-3 pb-4 md:px-2.5">
		<!-- Inline New Folder Form -->
		{#if creatingFolder}
				<form
					transition:slide={{ duration: 160, easing: cubicOut }}
					onsubmit={submitNewFolder}
					class="mx-1 mb-3 rounded-xl border border-[var(--notes-border)] bg-[var(--notes-editor)] p-2.5 shadow-xs md:mb-2.5 md:rounded-lg"
				>
					<div class="mb-1.5 flex items-center justify-between text-xs text-[var(--notes-text-muted)]">
						<span class="truncate">
							{parentFolderName ? `Subfolder in "${parentFolderName}"` : 'New Folder'}
						</span>
						<button
							type="button"
							onclick={() => (creatingFolder = false)}
							class="text-[var(--notes-text-muted)] hover:text-[var(--notes-text)]"
							aria-label="Cancel new folder"
						>
							✕
						</button>
					</div>
					<div class="flex gap-1.5">
						<input
							bind:this={newFolderInput}
							bind:value={newFolderName}
							onkeydown={(e) => {
								if (e.key === 'Escape') creatingFolder = false;
							}}
							placeholder="Folder name"
							class="min-w-0 flex-1 rounded-md border border-[var(--notes-border)] bg-[var(--notes-surface)] px-2.5 py-1.5 text-base text-[var(--notes-text)] outline-none focus:border-[var(--notes-accent)] md:text-sm"
						/>
						<button
							type="submit"
							disabled={creatingBusy || !newFolderName.trim()}
							class="rounded-md bg-[var(--notes-accent)] px-3.5 py-1.5 text-sm font-medium text-white transition hover:bg-[var(--notes-accent-hover)] disabled:opacity-50 md:px-3 md:text-xs dark:text-[#1c1c1e]"
						>
							Add
						</button>
					</div>
				</form>
			{/if}

			<!-- Folders Tree with Notes Inside -->
			<div class="mb-1.5 flex items-center justify-between px-2.5">
				<span
					class="text-xs font-semibold tracking-wider text-[var(--notes-text-muted)] uppercase"
				>
					Folders
				</span>
				<span class="text-xs tabular-nums text-[var(--notes-text-muted)]">
					{activeNotes.length} {activeNotes.length === 1 ? 'note' : 'notes'}
				</span>
			</div>

			<div class="space-y-1 md:space-y-0.5" role="tree" aria-label="Folders">
				{#each rootFolders as folder (folder.id)}
					<FolderTreeItem
						{folder}
						{childrenMap}
						{notesByFolderMap}
						noteCountMap={folderNoteCounts}
						{activeFolderId}
						{selectedNoteId}
						{expandedIds}
						{onToggleExpand}
						{onSelectNote}
						onCreateNoteInFolder={(folderId) => onCreateNote(folderId)}
						onStartCreateSubfolder={(parentId) => openCreateFolder(parentId)}
						onRename={onRenameFolder}
						onDelete={onDeleteFolder}
						{onTogglePinNote}
						{onDeleteNote}
					/>
				{/each}
			</div>

			<!-- Collapsible Recently Deleted Section -->
			<div class="mt-4 border-t border-[var(--notes-border-subtle)] pt-3">
				<div class="flex items-center justify-between gap-1 rounded-xl px-2 py-2 hover:bg-[var(--notes-hover)] md:rounded-lg md:px-2 md:py-1.5">
					<button
						type="button"
						onclick={() => (trashExpanded = !trashExpanded)}
						class="flex min-w-0 flex-1 items-center gap-2.5 text-left text-base font-medium text-[var(--notes-text)] md:gap-2 md:text-[14.5px]"
						aria-expanded={trashExpanded}
					>
						<ChevronRightIcon
							class="h-4 w-4 shrink-0 text-[var(--notes-text-muted)] transition-transform duration-150 md:h-3.5 md:w-3.5 {trashExpanded
								? 'rotate-90'
								: ''}"
						/>
						<TrashIcon class="h-5 w-5 shrink-0 text-[var(--notes-accent)] md:h-4.5 md:w-4.5" strokeWidth={1.8} />
						<span class="flex-1 truncate">Recently Deleted</span>
						{#if trashedNotes.length > 0}
							<span class="text-sm tabular-nums text-[var(--notes-text-muted)] md:text-xs">
								{trashedNotes.length}
							</span>
						{/if}
					</button>

					{#if trashExpanded && trashedNotes.length > 0}
						<button
							type="button"
							onclick={onEmptyTrash}
							class="shrink-0 rounded px-2 py-1 text-xs font-medium text-[var(--notes-danger)] hover:bg-red-500/10"
						>
							Empty
						</button>
					{/if}
				</div>

				{#if trashExpanded}
					<div
						transition:slide={{ duration: 180, easing: cubicOut }}
						class="mt-1 ml-4 space-y-1 border-l border-black/[0.11] pl-2.5 md:space-y-0.5 dark:border-white/[0.13]"
					>
						{#if trashedNotes.length === 0}
							<div class="px-2.5 py-2 text-sm italic text-[var(--notes-text-muted)] md:text-[13px]">
								No deleted notes
							</div>
						{:else}
							{#each trashedNotes as item (item.id)}
								{@const isSelected = selectedNoteId === item.id}
								<div
									class="group relative flex items-center gap-1.5 rounded-xl px-2.5 py-2 transition-colors md:rounded-lg md:py-1.5 {isSelected
										? 'bg-[var(--notes-accent-selected)]'
										: 'hover:bg-[var(--notes-hover)]'}"
								>
									<button
										type="button"
										onclick={() => onSelectNote(item.id)}
										class="min-w-0 flex-1 text-left"
									>
										<div class="truncate text-base text-[var(--notes-text)] md:text-sm">
											{item.title.trim() || 'Untitled Note'}
										</div>
										<div class="text-xs text-[var(--notes-text-muted)]">
											{item.deletedAt ? daysRemainingInTrash(item.deletedAt) : 30}d left
										</div>
									</button>
									<div
										class="pointer-events-none absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-0.5 rounded-md bg-[var(--notes-editor)]/90 px-0.5 py-0.5 opacity-0 shadow-xs backdrop-blur-xs transition-opacity group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100"
									>
										<button
											type="button"
											onclick={(e) => {
												e.stopPropagation();
												onRestoreNote(item);
											}}
											title="Recover note"
											aria-label="Recover note"
											class="rounded p-1.5 text-[var(--notes-accent)] hover:bg-black/10 md:p-1 dark:hover:bg-white/10"
										>
											<RestoreIcon class="h-4.5 w-4.5 md:h-4 md:w-4" />
										</button>
										<button
											type="button"
											onclick={(e) => {
												e.stopPropagation();
												onPermanentDeleteNote(item);
											}}
											title="Delete permanently"
											aria-label="Delete permanently"
											class="rounded p-1.5 text-[var(--notes-text-secondary)] hover:bg-red-500/15 hover:text-[var(--notes-danger)] md:p-1"
										>
											<TrashIcon class="h-4.5 w-4.5 md:h-4 md:w-4" strokeWidth={2} />
										</button>
									</div>
								</div>
							{/each}
						{/if}
					</div>
				{/if}
			</div>
	</div>

	<!-- Compact User Section: Shows ONLY user info; click toggles theme selector & logout -->
	<div bind:this={userSectionEl} class="relative shrink-0 border-t border-[var(--notes-border)] p-3 md:p-2.5">
		{#if userMenuOpen}
			<div
				transition:fly={{ y: 8, duration: 170, easing: cubicOut }}
				class="absolute right-3 bottom-full left-3 z-30 mb-2 rounded-2xl border border-[var(--notes-border)] bg-[var(--notes-editor)] p-3 shadow-xl shadow-black/10 md:right-2.5 md:left-2.5 md:rounded-xl md:p-2.5 dark:shadow-black/40"
				role="menu"
				aria-label="Account and appearance"
			>
				<div class="mb-2">
					<div class="mb-1.5 px-1 text-xs font-medium text-[var(--notes-text-muted)]">
						Appearance
					</div>
					<div
						class="grid grid-cols-3 rounded-lg bg-[var(--notes-surface)] p-0.5 text-sm font-medium md:text-xs"
						role="group"
						aria-label="Color theme"
					>
						{#each [['light', 'Light'], ['system', 'Auto'], ['dark', 'Dark']] as [value, label]}
							<button
								type="button"
								onclick={() => onChangeTheme(value as ThemePreference)}
								class="rounded-md py-1.5 transition {themePreference === value
									? 'bg-[var(--notes-editor)] text-[var(--notes-text)] shadow-2xs'
									: 'text-[var(--notes-text-secondary)] hover:text-[var(--notes-text)]'}"
							>
								{label}
							</button>
						{/each}
					</div>
				</div>

				<div class="my-2 h-px bg-[var(--notes-border-subtle)]"></div>

				<!-- Vim Mode Toggle -->
				<button
					type="button"
					role="switch"
					aria-checked={vimEnabled}
					onclick={onToggleVim}
					class="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2.5 text-left text-sm font-medium text-[var(--notes-text)] transition hover:bg-[var(--notes-hover)] md:px-2 md:py-2 md:text-[13px]"
				>
					<span class="flex items-center gap-2">
						<span class="font-mono text-xs font-bold text-[var(--notes-accent)]">VIM</span>
						<span>Vim Mode</span>
					</span>
					<span
						class="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors {vimEnabled
							? 'bg-[var(--notes-accent)]'
							: 'bg-black/15 dark:bg-white/20'}"
					>
						<span
							class="inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform {vimEnabled
								? 'translate-x-4.5'
								: 'translate-x-0.5'}"
						></span>
					</span>
				</button>

				<div class="my-2 h-px bg-[var(--notes-border-subtle)]"></div>

				<form method="post" action="?/signOut" use:enhance>
					<button
						type="submit"
						class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-left text-sm font-medium text-[var(--notes-danger)] transition hover:bg-red-500/10 md:px-2 md:py-2 md:text-[13px]"
					>
						<SignOutIcon class="h-4.5 w-4.5 md:h-4 md:w-4" />
						<span>Sign out</span>
					</button>
				</form>
			</div>
		{/if}

		<button
			type="button"
			onclick={() => (userMenuOpen = !userMenuOpen)}
			aria-expanded={userMenuOpen}
			aria-haspopup="menu"
			class="flex w-full items-center gap-3 rounded-xl p-2 text-left transition hover:bg-[var(--notes-hover)] md:gap-2.5 md:rounded-lg md:p-1.5"
		>
			<div
				class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--notes-accent)] text-xs font-semibold text-white md:h-8 md:w-8 dark:text-[#1c1c1e]"
			>
				{userInitials}
			</div>
			<div class="min-w-0 flex-1">
				<div class="truncate text-[15px] font-medium text-[var(--notes-text)] md:text-[13.5px]">{user.name}</div>
				<div class="truncate text-xs text-[var(--notes-text-muted)]">{user.email}</div>
			</div>
			<ChevronUpIcon
				class="h-4.5 w-4.5 shrink-0 text-[var(--notes-text-muted)] transition-transform duration-150 md:h-4 md:w-4 {userMenuOpen
					? 'rotate-180'
					: ''}"
			/>
		</button>
	</div>
</aside>
