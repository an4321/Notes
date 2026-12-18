<script lang="ts">
	import { enhance } from '$app/forms';
	import { fly, slide } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import type { FolderDTO, NoteDTO, ThemePreference, UserSummary } from '#lib/types.ts';
	import { daysRemainingInTrash, formatShortDate } from '#lib/dates.ts';
	import { stripMarkdown } from '#lib/markdown.ts';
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
		searchQuery: string;
		themePreference: ThemePreference;
		vimEnabled: boolean;
		searchInputRef?: HTMLInputElement;
		fullWidth?: boolean;
		onClose?: () => void;
		onSearchChange: (value: string) => void;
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
		searchQuery,
		themePreference,
		vimEnabled,
		searchInputRef = $bindable(),
		fullWidth = false,
		onClose,
		onSearchChange,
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

	let folderNameById = $derived(new Map(folders.map((f) => [f.id, f.name])));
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

	let searchResults = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		if (!q) return [];
		return activeNotes
			.filter((n) => n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q))
			.sort((a, b) => {
				if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
				return b.updatedAt - a.updatedAt;
			});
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
		: 'w-72 border-r border-[var(--notes-border)] lg:w-80'}"
	aria-label="Workspace sidebar"
>
	<!-- Top Brand Header + Quick Create Actions -->
	<div class="flex h-13 shrink-0 items-center justify-between gap-2 px-3.5">
		<div class="flex items-center gap-2.5">
			<div
				class="flex h-6 w-6 flex-col overflow-hidden rounded-md border border-black/10 bg-white shadow-2xs dark:border-white/10 dark:bg-[#2a2a2e]"
			>
				<div class="h-2 w-full bg-gradient-to-b from-[#facc15] to-[#eab308]"></div>
				<div class="flex flex-1 flex-col justify-center gap-0.5 px-1">
					<div class="h-[1.5px] w-full rounded bg-black/20 dark:bg-white/30"></div>
					<div class="h-[1.5px] w-2/3 rounded bg-black/20 dark:bg-white/30"></div>
				</div>
			</div>
			<span class="text-sm font-semibold tracking-tight text-[var(--notes-text)]">Magpie</span>
		</div>

		<div class="flex items-center gap-0.5">
			<button
				type="button"
				onclick={() => openCreateFolder(null)}
				title="New Folder"
				aria-label="New Folder"
				class="rounded-lg p-1.5 text-[var(--notes-text-secondary)] transition hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)]"
			>
				<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9">
					<path d="M12 10v6M9 13h6" />
					<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
				</svg>
			</button>
			<button
				type="button"
				onclick={() => onCreateNote(activeFolderId)}
				title="New Note"
				aria-label="Create new note"
				class="rounded-lg p-1.5 text-[var(--notes-accent)] transition hover:bg-[var(--notes-hover)]"
			>
				<svg
					class="h-4 w-4"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
				>
					<path d="M12 20h9" />
					<path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z" />
				</svg>
			</button>
			{#if onClose}
				<div class="mx-1 h-4 w-px bg-[var(--notes-border)]" aria-hidden="true"></div>
				<button
					type="button"
					onclick={onClose}
					title="Close"
					aria-label="Close folders menu"
					class="rounded-lg p-1.5 text-[var(--notes-text-secondary)] transition hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)]"
				>
					<svg class="h-4.5 w-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
						<path d="M18 6 6 18M6 6l12 12" />
					</svg>
				</button>
			{/if}
		</div>
	</div>

	<!-- Search Input -->
	<div class="shrink-0 px-3 pb-2.5">
		<div class="relative flex items-center">
			<svg
				class="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--notes-text-muted)]"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
			>
				<circle cx="11" cy="11" r="8" />
				<path d="m21 21-4.3-4.3" />
			</svg>
			<input
				bind:this={searchInputRef}
				type="search"
				value={searchQuery}
				oninput={(e) => onSearchChange(e.currentTarget.value)}
				placeholder="Search notes (⌘K)"
				aria-label="Search notes"
				class="w-full rounded-lg border border-transparent bg-black/[0.045] py-1.5 pr-7 pl-8 text-[13px] text-[var(--notes-text)] placeholder-[var(--notes-text-muted)] transition outline-none focus:border-[var(--notes-accent)]/60 focus:bg-[var(--notes-editor)] dark:bg-white/[0.06]"
			/>
			{#if searchQuery}
				<button
					type="button"
					onclick={() => onSearchChange('')}
					aria-label="Clear search"
					class="absolute right-2 rounded p-0.5 text-[var(--notes-text-muted)] hover:text-[var(--notes-text)]"
				>
					<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
						<path d="M18 6 6 18M6 6l12 12" />
					</svg>
				</button>
			{/if}
		</div>
	</div>

	<!-- Scrollable Content: Search Results OR Folders-with-Notes + Recently Deleted -->
	<div class="flex-1 overflow-y-auto px-2 pb-4">
		{#if searchQuery.trim()}
			<div class="px-2 pb-1.5 text-[11px] font-semibold tracking-wider text-[var(--notes-text-muted)] uppercase">
				Search Results ({searchResults.length})
			</div>
			{#if searchResults.length === 0}
				<p class="px-2.5 py-6 text-center text-xs text-[var(--notes-text-muted)]">
					No matching notes found
				</p>
			{:else}
				<div class="space-y-1">
					{#each searchResults as item (item.id)}
						{@const isSelected = selectedNoteId === item.id}
						{@const folderName = item.folderId ? folderNameById.get(item.folderId) : null}
						<button
							type="button"
							onclick={() => onSelectNote(item.id)}
							class="block w-full rounded-lg px-2.5 py-2 text-left transition {isSelected
								? 'bg-[var(--notes-accent-selected)]'
								: 'hover:bg-[var(--notes-hover)]'}"
						>
							<div class="truncate text-[13px] font-medium text-[var(--notes-text)]">
								{item.title.trim() || 'New Note'}
							</div>
							<div class="mt-0.5 truncate text-[11.5px] text-[var(--notes-text-muted)]">
								{stripMarkdown(item.content) || 'No additional text'}
							</div>
							{#if folderName}
								<div class="mt-1 text-[10.5px] text-[var(--notes-text-secondary)]">
									{folderName} · {formatShortDate(item.updatedAt)}
								</div>
							{/if}
						</button>
					{/each}
				</div>
			{/if}
		{:else}
			<!-- Inline New Folder Form -->
			{#if creatingFolder}
				<form
					transition:slide={{ duration: 160, easing: cubicOut }}
					onsubmit={submitNewFolder}
					class="mx-1 mb-2.5 rounded-lg border border-[var(--notes-border)] bg-[var(--notes-editor)] p-2 shadow-xs"
				>
					<div class="mb-1.5 flex items-center justify-between text-[11px] text-[var(--notes-text-muted)]">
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
							class="min-w-0 flex-1 rounded-md border border-[var(--notes-border)] bg-[var(--notes-surface)] px-2 py-1 text-xs text-[var(--notes-text)] outline-none focus:border-[var(--notes-accent)]"
						/>
						<button
							type="submit"
							disabled={creatingBusy || !newFolderName.trim()}
							class="rounded-md bg-[var(--notes-accent)] px-2.5 py-1 text-xs font-medium text-white transition hover:bg-[var(--notes-accent-hover)] disabled:opacity-50 dark:text-[#1c1c1e]"
						>
							Add
						</button>
					</div>
				</form>
			{/if}

			<!-- Folders Tree with Notes Inside -->
			<div class="mb-1 flex items-center justify-between px-2.5">
				<span
					class="text-[11px] font-semibold tracking-wider text-[var(--notes-text-muted)] uppercase"
				>
					Folders
				</span>
				<span class="text-[11px] tabular-nums text-[var(--notes-text-muted)]">
					{activeNotes.length} {activeNotes.length === 1 ? 'note' : 'notes'}
				</span>
			</div>

			<div class="space-y-0.5" role="tree" aria-label="Folders">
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
				<div class="flex items-center justify-between gap-1 rounded-lg px-1.5 py-1 hover:bg-[var(--notes-hover)]">
					<button
						type="button"
						onclick={() => (trashExpanded = !trashExpanded)}
						class="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[13px] font-medium text-[var(--notes-text)]"
						aria-expanded={trashExpanded}
					>
						<svg
							class="h-3 w-3 shrink-0 text-[var(--notes-text-muted)] transition-transform duration-150 {trashExpanded
								? 'rotate-90'
								: ''}"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2.4"
						>
							<path d="m9 18 6-6-6-6" />
						</svg>
						<svg
							class="h-4 w-4 shrink-0 text-[var(--notes-accent)]"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="1.8"
						>
							<path d="M3 6h18" />
							<path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
							<path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
						</svg>
						<span class="flex-1 truncate">Recently Deleted</span>
						{#if trashedNotes.length > 0}
							<span class="text-xs tabular-nums text-[var(--notes-text-muted)]">
								{trashedNotes.length}
							</span>
						{/if}
					</button>

					{#if trashExpanded && trashedNotes.length > 0}
						<button
							type="button"
							onclick={onEmptyTrash}
							class="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--notes-danger)] hover:bg-red-500/10"
						>
							Empty
						</button>
					{/if}
				</div>

				{#if trashExpanded}
					<div
						transition:slide={{ duration: 180, easing: cubicOut }}
						class="mt-1 ml-3.5 space-y-0.5 border-l border-black/[0.11] pl-2 dark:border-white/[0.13]"
					>
						{#if trashedNotes.length === 0}
							<div class="px-2 py-1.5 text-[12px] italic text-[var(--notes-text-muted)]">
								No deleted notes
							</div>
						{:else}
							{#each trashedNotes as item (item.id)}
								{@const isSelected = selectedNoteId === item.id}
								<div
									class="group relative flex items-center gap-1.5 rounded-lg px-2 py-1.5 transition-colors {isSelected
										? 'bg-[var(--notes-accent-selected)]'
										: 'hover:bg-[var(--notes-hover)]'}"
								>
									<button
										type="button"
										onclick={() => onSelectNote(item.id)}
										class="min-w-0 flex-1 text-left"
									>
										<div class="truncate text-[13px] text-[var(--notes-text)]">
											{item.title.trim() || 'Untitled Note'}
										</div>
										<div class="text-[10.5px] text-[var(--notes-text-muted)]">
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
											class="rounded p-1 text-[var(--notes-accent)] hover:bg-black/10 dark:hover:bg-white/10"
										>
											<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
												<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
												<path d="M3 3v5h5" />
											</svg>
										</button>
										<button
											type="button"
											onclick={(e) => {
												e.stopPropagation();
												onPermanentDeleteNote(item);
											}}
											title="Delete permanently"
											aria-label="Delete permanently"
											class="rounded p-1 text-[var(--notes-text-secondary)] hover:bg-red-500/15 hover:text-[var(--notes-danger)]"
										>
											<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
												<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14Z" />
											</svg>
										</button>
									</div>
								</div>
							{/each}
						{/if}
					</div>
				{/if}
			</div>
		{/if}
	</div>

	<!-- Compact User Section: Shows ONLY user info; click toggles theme selector & logout -->
	<div bind:this={userSectionEl} class="relative shrink-0 border-t border-[var(--notes-border)] p-2.5">
		{#if userMenuOpen}
			<div
				transition:fly={{ y: 8, duration: 170, easing: cubicOut }}
				class="absolute right-2.5 bottom-full left-2.5 z-30 mb-2 rounded-xl border border-[var(--notes-border)] bg-[var(--notes-editor)] p-2.5 shadow-xl shadow-black/10 dark:shadow-black/40"
				role="menu"
				aria-label="Account and appearance"
			>
				<div class="mb-2">
					<div class="mb-1.5 px-1 text-[11px] font-medium text-[var(--notes-text-muted)]">
						Appearance
					</div>
					<div
						class="grid grid-cols-3 rounded-lg bg-[var(--notes-surface)] p-0.5 text-[11.5px] font-medium"
						role="group"
						aria-label="Color theme"
					>
						{#each [['light', 'Light'], ['system', 'Auto'], ['dark', 'Dark']] as [value, label]}
							<button
								type="button"
								onclick={() => onChangeTheme(value as ThemePreference)}
								class="rounded-md py-1 transition {themePreference === value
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
					class="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-[var(--notes-text)] transition hover:bg-[var(--notes-hover)]"
				>
					<span class="flex items-center gap-2">
						<span class="font-mono text-[11px] font-bold text-[var(--notes-accent)]">VIM</span>
						<span>Vim Mode</span>
					</span>
					<span
						class="relative inline-flex h-4.5 w-8 shrink-0 items-center rounded-full transition-colors {vimEnabled
							? 'bg-[var(--notes-accent)]'
							: 'bg-black/15 dark:bg-white/20'}"
					>
						<span
							class="inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform {vimEnabled
								? 'translate-x-4'
								: 'translate-x-0.5'}"
						></span>
					</span>
				</button>

				<div class="my-2 h-px bg-[var(--notes-border-subtle)]"></div>

				<form method="post" action="?/signOut" use:enhance>
					<button
						type="submit"
						class="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-[var(--notes-danger)] transition hover:bg-red-500/10"
					>
						<svg
							class="h-3.5 w-3.5"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
						>
							<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
							<polyline points="16 17 21 12 16 7" />
							<line x1="21" x2="9" y1="12" y2="12" />
						</svg>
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
			class="flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left transition hover:bg-[var(--notes-hover)]"
		>
			<div
				class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--notes-accent)] text-[11px] font-semibold text-white dark:text-[#1c1c1e]"
			>
				{userInitials}
			</div>
			<div class="min-w-0 flex-1">
				<div class="truncate text-xs font-medium text-[var(--notes-text)]">{user.name}</div>
				<div class="truncate text-[11px] text-[var(--notes-text-muted)]">{user.email}</div>
			</div>
			<svg
				class="h-3.5 w-3.5 shrink-0 text-[var(--notes-text-muted)] transition-transform duration-150 {userMenuOpen
					? 'rotate-180'
					: ''}"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
			>
				<path d="m18 15-6-6-6 6" />
			</svg>
		</button>
	</div>
</aside>
