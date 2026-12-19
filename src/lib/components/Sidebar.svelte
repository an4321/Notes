<script lang="ts">
	import { enhance } from '$app/forms';
	import { fly, slide } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import type {
		AccentColor,
		AccentPreference,
		FolderDTO,
		NoteDTO,
		ThemePreference,
		UserSummary
	} from '#lib/types.ts';
	import { ACCENT_OPTIONS, getAccentLabel } from '#lib/accent.ts';
	import { daysRemainingInTrash } from '#lib/dates.ts';
	import {
		CheckIcon,
		ChevronRightIcon,
		CloseIcon,
		ComposeIcon,
		FolderMoveIcon,
		FolderPlusIcon,
		MoreHorizontalIcon,
		PencilIcon,
		PinIcon,
		RestoreIcon,
		SearchIcon,
		SettingsIcon,
		ShuffleIcon,
		SignOutIcon,
		TrashIcon
	} from '#lib/icons/index.ts';
	import FolderTreeItem from './FolderTreeItem.svelte';

	interface Props {
		user: UserSummary;
		folders: FolderDTO[];
		activeNotes: NoteDTO[];
		trashedNotes: NoteDTO[];
		activeFolderId: string | null;
		selectedNoteId: string | null;
		expandedIds: Set<string>;
		themePreference: ThemePreference;
		accentPreference: AccentPreference;
		activeAccent: AccentColor;
		vimEnabled: boolean;
		fullWidth?: boolean;
		safeArea?: boolean;
		onClose?: () => void;
		onOpenSearch: () => void;
		onToggleExpand: (folderId: string) => void;
		onSelectNote: (noteId: string) => void;
		onPrefetchNote?: (noteId: string) => void;
		onCreateNote: (folderId?: string | null) => void;
		onCreateFolder: (name: string, parentId: string | null) => Promise<void>;
		onRenameFolder: (folderId: string, newName: string) => Promise<void>;
		onMoveFolder: (folder: FolderDTO) => void;
		onDeleteFolder: (folder: FolderDTO) => void;
		onTogglePinNote: (note: NoteDTO) => void;
		onMoveNote: (note: NoteDTO) => void;
		onDeleteNote: (note: NoteDTO) => void;
		onRestoreNote: (note: NoteDTO) => void;
		onPermanentDeleteNote: (note: NoteDTO) => void;
		onEmptyTrash: () => void;
		onChangeTheme: (pref: ThemePreference) => void;
		onChangeAccent: (pref: AccentPreference) => void;
		onToggleVim: () => void;
	}

	let {
		user,
		folders,
		activeNotes,
		trashedNotes,
		activeFolderId,
		selectedNoteId,
		expandedIds,
		themePreference,
		accentPreference,
		activeAccent,
		vimEnabled,
		fullWidth = false,
		safeArea = true,
		onClose,
		onOpenSearch,
		onToggleExpand,
		onSelectNote,
		onPrefetchNote,
		onCreateNote,
		onCreateFolder,
		onRenameFolder,
		onMoveFolder,
		onDeleteFolder,
		onTogglePinNote,
		onMoveNote,
		onDeleteNote,
		onRestoreNote,
		onPermanentDeleteNote,
		onEmptyTrash,
		onChangeTheme,
		onChangeAccent,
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
	let asideEl: HTMLElement | undefined = $state();
	let itemMenuEl: HTMLDivElement | undefined = $state();
	let renamingFolderId = $state<string | null>(null);

	type SidebarItemMenu =
		| {
				key: string;
				kind: 'folder';
				folder: FolderDTO;
				left: number;
				top?: number;
				bottom?: number;
		  }
		| {
				key: string;
				kind: 'note';
				note: NoteDTO;
				left: number;
				top?: number;
				bottom?: number;
		  }
		| {
				key: string;
				kind: 'trashed';
				note: NoteDTO;
				left: number;
				top?: number;
				bottom?: number;
		  };

	let itemMenuOpen = $state(false);
	let activeItemMenu = $state<SidebarItemMenu | null>(null);
	let itemMenuFlyY = $state(-6);

	function closeItemMenu() {
		itemMenuOpen = false;
	}

	function computeMenuPosition(anchorEl: HTMLElement, estHeight: number) {
		const asideRect = asideEl?.getBoundingClientRect();
		const anchorRect = anchorEl.getBoundingClientRect();
		const menuWidth = window.innerWidth >= 768 ? 196 : 216;

		if (!asideRect) {
			return { left: 12, top: 64 };
		}

		const relRight = anchorRect.right - asideRect.left;
		const relTop = anchorRect.top - asideRect.top;
		const relBottom = anchorRect.bottom - asideRect.top;
		const left = Math.max(8, Math.min(relRight - menuWidth, asideRect.width - menuWidth - 8));
		const spaceBelow = asideRect.height - relBottom;
		const openUpward = spaceBelow < estHeight + 16 && relTop > estHeight;

		if (openUpward) {
			return { left, bottom: asideRect.height - relTop + 6 };
		}
		return { left, top: relBottom + 6 };
	}

	function toggleFolderMenu(folder: FolderDTO, anchorEl: HTMLElement) {
		const key = `folder:${folder.id}`;
		if (itemMenuOpen && activeItemMenu?.key === key) {
			closeItemMenu();
			return;
		}
		userMenuOpen = false;
		const estHeight = folder.isDefault ? 64 : 250;
		const pos = computeMenuPosition(anchorEl, estHeight);
		itemMenuFlyY = pos.bottom !== undefined ? 6 : -6;
		activeItemMenu = { key, kind: 'folder', folder, ...pos };
		itemMenuOpen = true;
	}

	function toggleNoteMenu(note: NoteDTO, anchorEl: HTMLElement) {
		const key = `note:${note.id}`;
		if (itemMenuOpen && activeItemMenu?.key === key) {
			closeItemMenu();
			return;
		}
		userMenuOpen = false;
		const pos = computeMenuPosition(anchorEl, 165);
		itemMenuFlyY = pos.bottom !== undefined ? 6 : -6;
		activeItemMenu = { key, kind: 'note', note, ...pos };
		itemMenuOpen = true;
	}

	function toggleTrashedMenu(note: NoteDTO, anchorEl: HTMLElement) {
		const key = `trashed:${note.id}`;
		if (itemMenuOpen && activeItemMenu?.key === key) {
			closeItemMenu();
			return;
		}
		userMenuOpen = false;
		const pos = computeMenuPosition(anchorEl, 120);
		itemMenuFlyY = pos.bottom !== undefined ? 6 : -6;
		activeItemMenu = { key, kind: 'trashed', note, ...pos };
		itemMenuOpen = true;
	}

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

	let userDisplayName = $derived.by(() => {
		const trimmed = user.name.trim();
		if (trimmed) return trimmed;
		return user.email.split('@')[0] || user.email;
	});

	let avatarFailed = $state(false);
	$effect(() => {
		void user.image;
		avatarFailed = false;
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
		const target = e.target as Node;
		if (userMenuOpen && userSectionEl && !userSectionEl.contains(target)) {
			userMenuOpen = false;
		}
		if (itemMenuOpen && itemMenuEl && !itemMenuEl.contains(target)) {
			closeItemMenu();
		}
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			if (userMenuOpen) userMenuOpen = false;
			if (itemMenuOpen) closeItemMenu();
		}
	}
</script>

<svelte:window onclick={handleWindowClick} onkeydown={handleWindowKeydown} />

<aside
	bind:this={asideEl}
	class="relative flex h-full shrink-0 flex-col bg-[var(--notes-sidebar)] select-none {fullWidth
		? 'w-full'
		: 'w-72 border-r border-[var(--notes-border)] lg:w-80'} {safeArea
		? fullWidth
			? 'pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]'
			: 'pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)]'
		: ''}"
	aria-label="Workspace sidebar"
>
	<!-- Top Brand Header + Quick Create Actions -->
	<div class="flex h-16 shrink-0 items-center justify-between gap-2 px-4 md:h-14 md:px-3.5">
		<div class="flex items-center gap-3 md:gap-2.5">
			<div
				class="flex h-8.5 w-8.5 flex-col overflow-hidden rounded-lg border border-black/10 bg-white shadow-2xs md:h-7 md:w-7 dark:border-white/10 dark:bg-[#2a2a2e]"
			>
				<div
					class="h-3 w-full bg-gradient-to-b from-[var(--notes-accent-brand-from)] to-[var(--notes-accent-brand-to)] md:h-2.5"
				></div>
				<div class="flex flex-1 flex-col justify-center gap-0.5 px-1.5 md:px-1">
					<div class="h-[1.5px] w-full rounded bg-black/20 dark:bg-white/30"></div>
					<div class="h-[1.5px] w-2/3 rounded bg-black/20 dark:bg-white/30"></div>
				</div>
			</div>
			<span class="text-[22px] font-bold tracking-tight text-[var(--notes-text)] md:text-base md:font-semibold">Magpie</span>
		</div>

		<div class="flex items-center gap-1 md:gap-0.5">
			<button
				type="button"
				onclick={onOpenSearch}
				title="Search notes"
				aria-label="Search notes"
				class="rounded-xl p-2.5 text-[var(--notes-text-secondary)] transition hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)] md:hidden"
			>
				<SearchIcon class="h-6 w-6" />
			</button>
			<button
				type="button"
				onclick={() => openCreateFolder(null)}
				title="New Folder"
				aria-label="New Folder"
				class="rounded-xl p-2.5 text-[var(--notes-text-secondary)] transition hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)] md:rounded-lg md:p-1.5"
			>
				<FolderPlusIcon class="h-6 w-6 md:h-4.5 md:w-4.5" />
			</button>
			<button
				type="button"
				onclick={() => onCreateNote(activeFolderId)}
				title="New Note"
				aria-label="Create new note"
				class="rounded-xl p-2.5 text-[var(--notes-accent)] transition hover:bg-[var(--notes-hover)] md:rounded-lg md:p-1.5"
			>
				<ComposeIcon class="h-6 w-6 md:h-4.5 md:w-4.5" />
			</button>
		</div>
	</div>

	<!-- Search Trigger Button (desktop full box; icon lives in header on small screens) -->
	<div class="hidden shrink-0 px-3 pb-2.5 md:block">
		<button
			type="button"
			onclick={onOpenSearch}
			aria-label="Search notes"
			class="flex w-full items-center gap-2 rounded-lg border border-transparent bg-black/[0.045] px-3 py-2 text-left text-sm text-[var(--notes-text-muted)] transition hover:bg-black/[0.07] hover:text-[var(--notes-text-secondary)] dark:bg-white/[0.06] dark:hover:bg-white/[0.09]"
		>
			<SearchIcon class="h-4 w-4 shrink-0" />
			<span class="min-w-0 flex-1 truncate">Search notes</span>
			<kbd
				class="rounded border border-[var(--notes-border)] bg-[var(--notes-editor)]/70 px-1.5 py-0.5 font-sans text-[11px] font-medium text-[var(--notes-text-muted)]"
			>
				⌘K
			</kbd>
		</button>
	</div>

	<!-- Scrollable Content: Folders-with-Notes + Recently Deleted -->
	<div
		onscroll={() => {
			if (itemMenuOpen) closeItemMenu();
		}}
		class="flex-1 overflow-y-auto px-3 pb-24 md:px-2.5 md:pb-20"
	>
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
							class="rounded-md bg-[var(--notes-accent)] px-3.5 py-1.5 text-sm font-medium text-[var(--notes-accent-foreground)] transition hover:bg-[var(--notes-accent-hover)] disabled:opacity-50 md:px-3 md:text-xs"
						>
							Add
						</button>
					</div>
				</form>
			{/if}

			<!-- Folders Tree with Notes Inside -->
			<div class="mb-2 flex items-center justify-between px-2.5 md:mb-1.5">
				<span
					class="text-[13px] font-semibold tracking-wider text-[var(--notes-text-muted)] uppercase md:text-xs"
				>
					Folders
				</span>
				<span class="text-[13px] tabular-nums text-[var(--notes-text-muted)] md:text-xs">
					{activeNotes.length} {activeNotes.length === 1 ? 'note' : 'notes'}
				</span>
			</div>

			<div class="space-y-1 md:space-y-0.5" role="tree" aria-label="Folders">
				{#each rootFolders as folder (folder.id)}
					<FolderTreeItem
						{folder}
						{childrenMap}
						{notesByFolderMap}
						{activeFolderId}
						{selectedNoteId}
						{expandedIds}
						openMenuKey={itemMenuOpen ? (activeItemMenu?.key ?? null) : null}
						{renamingFolderId}
						{onToggleExpand}
						{onSelectNote}
						{onPrefetchNote}
						onStartRename={(folderId) => (renamingFolderId = folderId)}
						onCancelRename={() => (renamingFolderId = null)}
						onRename={onRenameFolder}
						onOpenFolderMenu={toggleFolderMenu}
						onOpenNoteMenu={toggleNoteMenu}
					/>
				{/each}
			</div>

			<!-- Collapsible Recently Deleted Section -->
			<div class="mt-4 border-t border-[var(--notes-border-subtle)] pt-3">
				<div class="flex min-h-[48px] items-center justify-between gap-1 rounded-xl px-2.5 py-2.5 hover:bg-[var(--notes-hover)] md:min-h-0 md:rounded-lg md:px-2 md:py-1.5">
					<button
						type="button"
						onclick={() => (trashExpanded = !trashExpanded)}
						class="flex min-w-0 flex-1 items-center gap-3 text-left text-[17px] font-medium text-[var(--notes-text)] md:gap-2 md:text-[14.5px]"
						aria-expanded={trashExpanded}
					>
						<ChevronRightIcon
							class="h-4.5 w-4.5 shrink-0 text-[var(--notes-text-muted)] transition-transform duration-150 md:h-3.5 md:w-3.5 {trashExpanded
								? 'rotate-90'
								: ''}"
						/>
						<TrashIcon class="h-6 w-6 shrink-0 text-[var(--notes-accent)] md:h-4.5 md:w-4.5" strokeWidth={1.8} />
						<span class="flex-1 truncate">Recently Deleted</span>
						{#if trashedNotes.length > 0}
							<span class="text-[15px] tabular-nums text-[var(--notes-text-muted)] md:text-xs">
								{trashedNotes.length}
							</span>
						{/if}
					</button>

					{#if trashExpanded && trashedNotes.length > 0}
						<button
							type="button"
							onclick={onEmptyTrash}
							class="shrink-0 rounded px-2.5 py-1 text-sm font-medium text-[var(--notes-danger)] hover:bg-[var(--notes-danger-soft)] md:px-2 md:text-xs"
						>
							Empty
						</button>
					{/if}
				</div>

				{#if trashExpanded}
					<div
						transition:slide={{ duration: 180, easing: cubicOut }}
						class="mt-1 ml-4.5 space-y-1 border-l border-black/[0.11] pl-3 md:ml-4 md:space-y-0.5 md:pl-2.5 dark:border-white/[0.13]"
					>
						{#if trashedNotes.length === 0}
							<div class="px-3 py-2 text-[15px] italic text-[var(--notes-text-muted)] md:px-2.5 md:text-[13px]">
								No deleted notes
							</div>
						{:else}
							{#each trashedNotes as item (item.id)}
								{@const isSelected = selectedNoteId === item.id}
								{@const isTrashedMenuOpen = itemMenuOpen && activeItemMenu?.key === `trashed:${item.id}`}
								{@const trashedLabel = item.title.trim() || 'Untitled Note'}
								<div
									class="group relative flex min-h-[48px] items-center gap-2 rounded-xl px-3 py-2.5 transition-colors md:min-h-0 md:gap-1.5 md:rounded-lg md:px-2.5 md:py-1.5 {isSelected
										? 'bg-[var(--notes-accent-selected)]'
										: 'hover:bg-[var(--notes-hover)]'}"
								>
									<button
										type="button"
										onclick={() => onSelectNote(item.id)}
										onmouseenter={() => onPrefetchNote?.(item.id)}
										onfocus={() => onPrefetchNote?.(item.id)}
										class="min-w-0 flex-1 text-left"
									>
										<div class="truncate text-[17px] text-[var(--notes-text)] md:text-sm">
											{trashedLabel}
										</div>
										<div class="text-[13px] text-[var(--notes-text-muted)] md:text-xs">
											{item.deletedAt ? daysRemainingInTrash(item.deletedAt) : 30}d left
										</div>
									</button>
									<button
										type="button"
										onclick={(e) => {
											e.stopPropagation();
											toggleTrashedMenu(item, e.currentTarget);
										}}
										title={`Options for ${trashedLabel}`}
										aria-label={`Options for ${trashedLabel}`}
										aria-haspopup="menu"
										aria-expanded={isTrashedMenuOpen}
										class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition md:absolute md:top-1/2 md:right-1.5 md:h-7 md:w-7 md:-translate-y-1/2 {isTrashedMenuOpen
											? 'bg-black/10 text-[var(--notes-text)] opacity-100 md:pointer-events-auto dark:bg-white/15'
											: 'text-[var(--notes-text-muted)] hover:bg-black/10 hover:text-[var(--notes-text)] md:pointer-events-none md:opacity-0 md:group-focus-within:pointer-events-auto md:group-focus-within:opacity-100 md:group-hover:pointer-events-auto md:group-hover:opacity-100 dark:hover:bg-white/10'}"
									>
										<MoreHorizontalIcon class="h-5 w-5 md:h-4 md:w-4" />
									</button>
								</div>
							{/each}
						{/if}
					</div>
				{/if}
			</div>
	</div>

	<!-- Floating Item Options Menu (Folders, Active Notes, Trashed Notes) -->
	{#if itemMenuOpen && activeItemMenu}
		<div
			bind:this={itemMenuEl}
			transition:fly={{ y: itemMenuFlyY, duration: 150, easing: cubicOut }}
			role="menu"
			aria-label="Item actions"
			class="absolute z-40 w-[216px] overflow-hidden rounded-2xl border border-[var(--notes-border)] bg-[var(--notes-editor)] p-1.5 shadow-2xl shadow-black/15 md:w-[196px] md:rounded-xl dark:shadow-black/55"
			style="left: {activeItemMenu.left}px; {activeItemMenu.bottom !== undefined
				? `bottom: ${activeItemMenu.bottom}px;`
				: `top: ${activeItemMenu.top ?? 0}px;`}"
		>
			{#if activeItemMenu.kind === 'folder'}
				{@const targetFolder = activeItemMenu.folder}
				<button
					type="button"
					role="menuitem"
					onclick={() => {
						closeItemMenu();
						onCreateNote(targetFolder.id);
					}}
					class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[15px] font-medium text-[var(--notes-text)] transition hover:bg-[var(--notes-hover)] md:rounded-lg md:px-2.5 md:py-2 md:text-[13.5px]"
				>
					<ComposeIcon class="h-4.5 w-4.5 shrink-0 text-[var(--notes-accent)] md:h-4 md:w-4" />
					<span>New Note</span>
				</button>

				{#if !targetFolder.isDefault}
					<button
						type="button"
						role="menuitem"
						onclick={() => {
							closeItemMenu();
							openCreateFolder(targetFolder.id);
						}}
						class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[15px] font-medium text-[var(--notes-text)] transition hover:bg-[var(--notes-hover)] md:rounded-lg md:px-2.5 md:py-2 md:text-[13.5px]"
					>
						<FolderPlusIcon class="h-4.5 w-4.5 shrink-0 text-[var(--notes-text-secondary)] md:h-4 md:w-4" />
						<span>New Subfolder</span>
					</button>

					<button
						type="button"
						role="menuitem"
						onclick={() => {
							closeItemMenu();
							onMoveFolder(targetFolder);
						}}
						class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[15px] font-medium text-[var(--notes-text)] transition hover:bg-[var(--notes-hover)] md:rounded-lg md:px-2.5 md:py-2 md:text-[13.5px]"
					>
						<FolderMoveIcon class="h-4.5 w-4.5 shrink-0 text-[var(--notes-text-secondary)] md:h-4 md:w-4" />
						<span>Move Folder</span>
					</button>

					<button
						type="button"
						role="menuitem"
						onclick={() => {
							closeItemMenu();
							renamingFolderId = targetFolder.id;
						}}
						class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[15px] font-medium text-[var(--notes-text)] transition hover:bg-[var(--notes-hover)] md:rounded-lg md:px-2.5 md:py-2 md:text-[13.5px]"
					>
						<PencilIcon class="h-4.5 w-4.5 shrink-0 text-[var(--notes-text-secondary)] md:h-4 md:w-4" />
						<span>Rename</span>
					</button>

					<div class="my-1 h-px bg-[var(--notes-border-subtle)]"></div>

					<button
						type="button"
						role="menuitem"
						onclick={() => {
							closeItemMenu();
							onDeleteFolder(targetFolder);
						}}
						class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[15px] font-medium text-[var(--notes-danger)] transition hover:bg-[var(--notes-danger-soft)] md:rounded-lg md:px-2.5 md:py-2 md:text-[13.5px]"
					>
						<TrashIcon class="h-4.5 w-4.5 shrink-0 md:h-4 md:w-4" strokeWidth={2} />
						<span>Delete Folder</span>
					</button>
				{/if}
			{:else if activeItemMenu.kind === 'note'}
				{@const targetNote = activeItemMenu.note}
				<button
					type="button"
					role="menuitem"
					onclick={() => {
						closeItemMenu();
						onTogglePinNote(targetNote);
					}}
					class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[15px] font-medium text-[var(--notes-text)] transition hover:bg-[var(--notes-hover)] md:rounded-lg md:px-2.5 md:py-2 md:text-[13.5px]"
				>
					<PinIcon
						class="h-4.5 w-4.5 shrink-0 md:h-4 md:w-4 {targetNote.isPinned
							? 'text-[var(--notes-accent)]'
							: 'text-[var(--notes-text-secondary)]'}"
						strokeWidth={2}
						filled={targetNote.isPinned}
					/>
					<span>{targetNote.isPinned ? 'Unpin Note' : 'Pin Note'}</span>
				</button>

				<button
					type="button"
					role="menuitem"
					onclick={() => {
						closeItemMenu();
						onMoveNote(targetNote);
					}}
					class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[15px] font-medium text-[var(--notes-text)] transition hover:bg-[var(--notes-hover)] md:rounded-lg md:px-2.5 md:py-2 md:text-[13.5px]"
				>
					<FolderMoveIcon class="h-4.5 w-4.5 shrink-0 text-[var(--notes-text-secondary)] md:h-4 md:w-4" />
					<span>Move Note</span>
				</button>

				<div class="my-1 h-px bg-[var(--notes-border-subtle)]"></div>

				<button
					type="button"
					role="menuitem"
					onclick={() => {
						closeItemMenu();
						onDeleteNote(targetNote);
					}}
					class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[15px] font-medium text-[var(--notes-danger)] transition hover:bg-[var(--notes-danger-soft)] md:rounded-lg md:px-2.5 md:py-2 md:text-[13.5px]"
				>
					<TrashIcon class="h-4.5 w-4.5 shrink-0 md:h-4 md:w-4" strokeWidth={2} />
					<span>Delete Note</span>
				</button>
			{:else if activeItemMenu.kind === 'trashed'}
				{@const targetTrashed = activeItemMenu.note}
				<button
					type="button"
					role="menuitem"
					onclick={() => {
						closeItemMenu();
						onRestoreNote(targetTrashed);
					}}
					class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[15px] font-medium text-[var(--notes-text)] transition hover:bg-[var(--notes-hover)] md:rounded-lg md:px-2.5 md:py-2 md:text-[13.5px]"
				>
					<RestoreIcon class="h-4.5 w-4.5 shrink-0 text-[var(--notes-accent)] md:h-4 md:w-4" />
					<span>Recover Note</span>
				</button>

				<div class="my-1 h-px bg-[var(--notes-border-subtle)]"></div>

				<button
					type="button"
					role="menuitem"
					onclick={() => {
						closeItemMenu();
						onPermanentDeleteNote(targetTrashed);
					}}
					class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[15px] font-medium text-[var(--notes-danger)] transition hover:bg-[var(--notes-danger-soft)] md:rounded-lg md:px-2.5 md:py-2 md:text-[13.5px]"
				>
					<TrashIcon class="h-4.5 w-4.5 shrink-0 md:h-4 md:w-4" strokeWidth={2} />
					<span>Delete Permanently</span>
				</button>
			{/if}
		</div>
	{/if}

	<!-- Floating User & Settings Dock (no separator; floats cleanly over sidebar list) -->
	<div
		bind:this={userSectionEl}
		class="pointer-events-none absolute inset-x-0 bottom-0 z-20 {onClose
			? 'px-4'
			: 'px-3'} {safeArea
			? 'pb-[calc(0.875rem+env(safe-area-inset-bottom))]'
			: 'pb-3'}"
	>
		{#if userMenuOpen}
			<div
				transition:fly={{ y: 8, duration: 170, easing: cubicOut }}
				class="pointer-events-auto absolute right-4 bottom-full left-4 z-30 mb-2.5 rounded-2xl border border-[var(--notes-border)] bg-[var(--notes-editor)] p-3.5 shadow-2xl shadow-black/15 md:right-3 md:left-3 md:rounded-2xl md:p-3 dark:shadow-black/55"
				role="menu"
				aria-label="Account and appearance"
			>
				<div class="mb-3 px-1">
					<div class="truncate text-base font-semibold text-[var(--notes-text)] md:text-[15px]">
						{user.name}
					</div>
					<div class="truncate text-sm text-[var(--notes-text-muted)] md:text-[13px]">{user.email}</div>
				</div>

				<div class="mb-3 h-px bg-[var(--notes-border-subtle)]"></div>

				<div class="mb-3">
					<div class="mb-2 px-1 text-[13px] font-medium text-[var(--notes-text-muted)] md:text-xs">
						Appearance
					</div>
					<div
						class="grid grid-cols-3 rounded-xl bg-[var(--notes-surface)] p-1 text-[15px] font-medium md:rounded-lg md:p-0.5 md:text-sm"
						role="group"
						aria-label="Color theme"
					>
						{#each [['light', 'Light'], ['system', 'Auto'], ['dark', 'Dark']] as [value, label]}
							<button
								type="button"
								onclick={() => onChangeTheme(value as ThemePreference)}
								class="rounded-lg py-2 transition md:rounded-md md:py-1.5 {themePreference === value
									? 'bg-[var(--notes-editor)] text-[var(--notes-text)] shadow-2xs'
									: 'text-[var(--notes-text-secondary)] hover:text-[var(--notes-text)]'}"
							>
								{label}
							</button>
						{/each}
					</div>
				</div>

				<div class="mb-2.5">
					<div class="mb-2 flex items-center justify-between px-1 text-[13px] md:text-xs">
						<span class="font-medium text-[var(--notes-text-muted)]">Accent Color</span>
						<span class="text-[var(--notes-text-secondary)]">
							{accentPreference === 'random'
								? `Random · ${getAccentLabel(activeAccent)}`
								: getAccentLabel(activeAccent)}
						</span>
					</div>
					<div
						class="flex items-center justify-between rounded-xl bg-[var(--notes-surface)] px-2.5 py-2 md:rounded-lg md:px-2 md:py-1.5"
						role="radiogroup"
						aria-label="Accent color"
					>
						{#each ACCENT_OPTIONS as option (option.id)}
							{@const isSelected = accentPreference === option.id}
							<button
								type="button"
								role="radio"
								aria-checked={isSelected}
								aria-label={option.label}
								title={option.label}
								onclick={() => onChangeAccent(option.id)}
								style="--swatch-light: {option.swatchLight}; --swatch-dark: {option.swatchDark};"
								class="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--swatch-light)] transition-transform hover:scale-110 active:scale-95 md:h-5.5 md:w-5.5 lg:h-6 lg:w-6 dark:bg-[var(--swatch-dark)] {isSelected
									? 'ring-2 ring-[var(--notes-text)] ring-offset-2 ring-offset-[var(--notes-surface)]'
									: 'ring-1 ring-black/10 dark:ring-white/15'}"
							>
								{#if isSelected}
									<CheckIcon
										class="h-3.5 w-3.5 text-white md:h-3 md:w-3 dark:text-[#1c1c1e]"
										strokeWidth={3}
									/>
								{/if}
							</button>
						{/each}

						<button
							type="button"
							role="radio"
							aria-checked={accentPreference === 'random'}
							aria-label="Random"
							title={accentPreference === 'random'
								? 'Random (click to shuffle now)'
								: 'Random (changes on every reload)'}
							onclick={() => onChangeAccent('random')}
							style="background: conic-gradient(from 0deg, #f5c231, #fb923c, #f87171, #f472b6, #a78bfa, #60a5fa, #4ade80, #f5c231);"
							class="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white transition-transform hover:scale-110 active:scale-95 md:h-5.5 md:w-5.5 lg:h-6 lg:w-6 {accentPreference ===
							'random'
								? 'ring-2 ring-[var(--notes-text)] ring-offset-2 ring-offset-[var(--notes-surface)]'
								: 'ring-1 ring-black/10 dark:ring-white/15'}"
						>
							<ShuffleIcon
								class="h-3.5 w-3.5 drop-shadow-[0_1px_1.5px_rgba(0,0,0,0.65)] md:h-3 md:w-3"
								strokeWidth={2.6}
							/>
						</button>
					</div>
				</div>

				<div class="my-2.5 h-px bg-[var(--notes-border-subtle)]"></div>

				<!-- Vim Mode Toggle -->
				<button
					type="button"
					role="switch"
					aria-checked={vimEnabled}
					onclick={onToggleVim}
					class="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2.5 text-left text-base font-medium text-[var(--notes-text)] transition hover:bg-[var(--notes-hover)] md:rounded-lg md:px-2 md:py-2 md:text-[14.5px]"
				>
					<span class="flex items-center gap-2.5 md:gap-2">
						<span class="font-mono text-[13px] font-bold text-[var(--notes-accent)] md:text-xs">VIM</span>
						<span>Vim Mode</span>
					</span>
					<span
						class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors md:h-5.5 md:w-10 {vimEnabled
							? 'bg-[var(--notes-accent)]'
							: 'bg-black/15 dark:bg-white/20'}"
					>
						<span
							class="inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform md:h-4.5 md:w-4.5 {vimEnabled
								? 'translate-x-5.5 md:translate-x-5'
								: 'translate-x-0.5'}"
						></span>
					</span>
				</button>

				<div class="my-2.5 h-px bg-[var(--notes-border-subtle)]"></div>

				<form method="post" action="?/signOut" use:enhance>
					<button
						type="submit"
						class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-left text-base font-medium text-[var(--notes-danger)] transition hover:bg-[var(--notes-danger-soft)] md:rounded-lg md:px-2 md:py-2 md:text-[14.5px]"
					>
						<SignOutIcon class="h-5 w-5 md:h-4.5 md:w-4.5" />
						<span>Sign out</span>
					</button>
				</form>
			</div>
		{/if}

		{#if onClose}
			<!-- Mobile Floating Pill + Circular Close Button -->
			<div class="flex items-center gap-3">
				<div
					class="pointer-events-auto flex h-14 min-w-0 flex-1 items-center justify-between gap-2.5 rounded-full border border-[var(--notes-border)] bg-[var(--notes-toolbar)] py-2 pr-2 pl-2.5 shadow-lg shadow-black/10 backdrop-blur-xl dark:shadow-black/50"
				>
					<div class="flex min-w-0 flex-1 items-center gap-3">
						{#if user.image && !avatarFailed}
							<img
								src={user.image}
								alt={userDisplayName}
								onerror={() => (avatarFailed = true)}
								class="h-10 w-10 shrink-0 rounded-full object-cover ring-1 ring-black/10 dark:ring-white/15"
							/>
						{:else}
							<div
								class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--notes-accent)] text-sm font-semibold text-[var(--notes-accent-foreground)] shadow-2xs ring-1 ring-black/10 dark:ring-white/15"
							>
								{userInitials}
							</div>
						{/if}
						<span class="truncate text-base font-semibold tracking-tight text-[var(--notes-text)]">
							{userDisplayName}
						</span>
					</div>

					<button
						type="button"
						onclick={() => (userMenuOpen = !userMenuOpen)}
						aria-expanded={userMenuOpen}
						aria-haspopup="menu"
						aria-label="Settings"
						title="Settings"
						class="flex h-10.5 w-10.5 shrink-0 items-center justify-center rounded-full transition active:scale-95 {userMenuOpen
							? 'bg-[var(--notes-accent-soft)] text-[var(--notes-accent)]'
							: 'text-[var(--notes-text-secondary)] hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)]'}"
					>
						<SettingsIcon
							class="h-5.5 w-5.5 transition-transform duration-200 {userMenuOpen ? 'rotate-45' : ''}"
						/>
					</button>
				</div>

				<button
					type="button"
					onclick={onClose}
					title="Close"
					aria-label="Close sidebar"
					class="pointer-events-auto flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-[var(--notes-border)] bg-[var(--notes-toolbar)] text-[var(--notes-text-secondary)] shadow-lg shadow-black/10 backdrop-blur-xl transition hover:text-[var(--notes-text)] active:scale-95 dark:shadow-black/50"
				>
					<CloseIcon class="h-6 w-6" />
				</button>
			</div>
		{:else}
			<!-- Desktop Floating User & Settings Pill -->
			<div
				class="pointer-events-auto flex h-12 items-center justify-between gap-2.5 rounded-full border border-[var(--notes-border)] bg-[var(--notes-toolbar)] py-1.5 pr-1.5 pl-2 shadow-lg shadow-black/8 backdrop-blur-xl dark:shadow-black/45"
			>
				<div class="flex min-w-0 flex-1 items-center gap-2.5">
					{#if user.image && !avatarFailed}
						<img
							src={user.image}
							alt={userDisplayName}
							onerror={() => (avatarFailed = true)}
							class="h-8.5 w-8.5 shrink-0 rounded-full object-cover ring-1 ring-black/10 dark:ring-white/15"
						/>
					{:else}
						<div
							class="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-full bg-[var(--notes-accent)] text-[13px] font-semibold text-[var(--notes-accent-foreground)] shadow-2xs ring-1 ring-black/10 dark:ring-white/15"
						>
							{userInitials}
						</div>
					{/if}
					<span class="truncate text-[14.5px] font-semibold tracking-tight text-[var(--notes-text)]">
						{userDisplayName}
					</span>
				</div>

				<button
					type="button"
					onclick={() => (userMenuOpen = !userMenuOpen)}
					aria-expanded={userMenuOpen}
					aria-haspopup="menu"
					aria-label="Settings"
					title="Settings"
					class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition active:scale-95 {userMenuOpen
						? 'bg-[var(--notes-accent-soft)] text-[var(--notes-accent)]'
						: 'text-[var(--notes-text-secondary)] hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)]'}"
				>
					<SettingsIcon
						class="h-5 w-5 transition-transform duration-200 {userMenuOpen ? 'rotate-45' : ''}"
					/>
				</button>
			</div>
		{/if}
	</div>
</aside>
