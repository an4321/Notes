<script lang="ts">
	import { slide } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import type { FolderDTO, NoteDTO } from '#lib/types.ts';
	import {
		ChevronRightIcon,
		FileTextIcon,
		FolderIcon,
		MoreHorizontalIcon,
		PinIcon
	} from '#lib/icons/index.ts';
	import Self from './FolderTreeItem.svelte';

	interface Props {
		folder: FolderDTO;
		childrenMap: Map<string | null, FolderDTO[]>;
		notesByFolderMap: Map<string, NoteDTO[]>;
		activeFolderId: string | null;
		selectedNoteId: string | null;
		expandedIds: Set<string>;
		openMenuKey: string | null;
		renamingFolderId: string | null;
		onToggleExpand: (folderId: string) => void;
		onSelectNote: (noteId: string) => void;
		onPrefetchNote?: (noteId: string) => void;
		onStartRename: (folderId: string) => void;
		onCancelRename: () => void;
		onRename: (folderId: string, newName: string) => Promise<void>;
		onOpenFolderMenu: (folder: FolderDTO, anchorEl: HTMLElement) => void;
		onOpenNoteMenu: (note: NoteDTO, anchorEl: HTMLElement) => void;
	}

	let {
		folder,
		childrenMap,
		notesByFolderMap,
		activeFolderId,
		selectedNoteId,
		expandedIds,
		openMenuKey,
		renamingFolderId,
		onToggleExpand,
		onSelectNote,
		onPrefetchNote,
		onStartRename,
		onCancelRename,
		onRename,
		onOpenFolderMenu,
		onOpenNoteMenu
	}: Props = $props();

	let children = $derived(childrenMap.get(folder.id) ?? []);
	let folderNotes = $derived(notesByFolderMap.get(folder.id) ?? []);
	let isExpanded = $derived(expandedIds.has(folder.id));
	let isActiveFolder = $derived(activeFolderId === folder.id);
	let isFolderMenuOpen = $derived(openMenuKey === `folder:${folder.id}`);
	let editing = $derived(renamingFolderId === folder.id);

	let draftName = $state('');
	let renameInput: HTMLInputElement | undefined = $state();

	$effect(() => {
		if (editing) {
			draftName = folder.name;
			queueMicrotask(() => {
				renameInput?.focus();
				renameInput?.select();
			});
		}
	});

	function handleDoubleClick(e: MouseEvent) {
		e.stopPropagation();
		if (folder.isDefault) return;
		onStartRename(folder.id);
	}

	async function commitRename() {
		if (!editing) return;
		const trimmed = draftName.trim();
		onCancelRename();
		if (trimmed && trimmed !== folder.name) {
			await onRename(folder.id, trimmed);
		}
	}

	function cancelRename() {
		draftName = folder.name;
		onCancelRename();
	}
</script>

<div>
	<!-- Folder Row -->
	<div
		class="group relative flex min-h-[48px] items-center gap-2 rounded-xl px-2.5 py-2.5 text-[17px] transition-colors select-none md:min-h-[36px] md:gap-1.5 md:rounded-lg md:px-2 md:py-1.5 md:text-[14.5px] {isActiveFolder
			? 'bg-black/[0.045] font-medium text-[var(--notes-text)] dark:bg-white/[0.06]'
			: 'text-[var(--notes-text)] hover:bg-[var(--notes-hover)]'}"
		role="treeitem"
		aria-expanded={isExpanded}
		aria-selected={isActiveFolder}
	>
		<!-- Expand / Collapse Chevron -->
		<button
			type="button"
			onclick={(e) => {
				e.stopPropagation();
				onToggleExpand(folder.id);
			}}
			class="flex h-7 w-7 shrink-0 items-center justify-center rounded text-[var(--notes-text-muted)] transition hover:text-[var(--notes-text)] md:h-5 md:w-5"
			aria-label={isExpanded ? `Collapse ${folder.name}` : `Expand ${folder.name}`}
		>
			<ChevronRightIcon
				class="h-4.5 w-4.5 transition-transform duration-150 md:h-3.5 md:w-3.5 {isExpanded ? 'rotate-90' : ''}"
			/>
		</button>

		{#if editing}
			<div class="flex min-w-0 flex-1 items-center gap-2.5 md:gap-2">
				<FolderIcon class="h-6 w-6 shrink-0 text-[var(--notes-accent)] md:h-4.5 md:w-4.5" />
				<input
					bind:this={renameInput}
					bind:value={draftName}
					onblur={commitRename}
					onkeydown={(e) => {
						if (e.key === 'Enter') {
							e.preventDefault();
							commitRename();
						} else if (e.key === 'Escape') {
							e.preventDefault();
							cancelRename();
						}
					}}
					class="min-w-0 flex-1 rounded border border-[var(--notes-accent)] bg-[var(--notes-editor)] px-2 py-0.5 text-[17px] text-[var(--notes-text)] outline-none md:px-1.5 md:text-sm"
					aria-label="Rename folder"
				/>
			</div>
		{:else}
			<button
				type="button"
				onclick={() => onToggleExpand(folder.id)}
				ondblclick={handleDoubleClick}
				class="flex min-w-0 flex-1 items-center gap-3 text-left md:gap-2 {isFolderMenuOpen
					? 'md:pr-7'
					: 'md:group-focus-within:pr-7 md:group-hover:pr-7'}"
			>
				<FolderIcon class="h-6 w-6 shrink-0 text-[var(--notes-accent)] md:h-4.5 md:w-4.5" />
				<span class="truncate font-medium">{folder.name}</span>
			</button>

			<button
				type="button"
				onclick={(e) => {
					e.stopPropagation();
					onOpenFolderMenu(folder, e.currentTarget);
				}}
				title={`Options for ${folder.name}`}
				aria-label={`Options for ${folder.name}`}
				aria-haspopup="menu"
				aria-expanded={isFolderMenuOpen}
				class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition md:absolute md:top-1/2 md:right-1.5 md:h-7 md:w-7 md:-translate-y-1/2 {isFolderMenuOpen
					? 'bg-black/10 text-[var(--notes-text)] opacity-100 md:pointer-events-auto dark:bg-white/15'
					: 'text-[var(--notes-text-muted)] hover:bg-black/10 hover:text-[var(--notes-text)] md:pointer-events-none md:opacity-0 md:group-focus-within:pointer-events-auto md:group-focus-within:opacity-100 md:group-hover:pointer-events-auto md:group-hover:opacity-100 dark:hover:bg-white/10'}"
			>
				<MoreHorizontalIcon class="h-5 w-5 md:h-4 md:w-4" />
			</button>
		{/if}
	</div>

	<!-- Expanded Children: Nested Subfolders + Notes inside this folder -->
	{#if isExpanded}
		<div
			transition:slide={{ duration: 180, easing: cubicOut }}
			role="group"
			class="mt-1 ml-4.5 space-y-1 border-l border-black/[0.11] pl-3 md:mt-0.5 md:ml-3.5 md:space-y-0.5 md:pl-2 dark:border-white/[0.13]"
		>
			{#each children as child (child.id)}
				<Self
					folder={child}
					{childrenMap}
					{notesByFolderMap}
					{activeFolderId}
					{selectedNoteId}
					{expandedIds}
					{openMenuKey}
					{renamingFolderId}
					{onToggleExpand}
					{onSelectNote}
					{onPrefetchNote}
					{onStartRename}
					{onCancelRename}
					{onRename}
					{onOpenFolderMenu}
					{onOpenNoteMenu}
				/>
			{/each}

			{#each folderNotes as item (item.id)}
				{@const isSelected = selectedNoteId === item.id}
				{@const isNoteMenuOpen = openMenuKey === `note:${item.id}`}
				{@const noteLabel = item.title.trim() || 'New Note'}
				<div
					class="group relative flex min-h-[48px] items-center gap-2 rounded-xl px-3 py-2.5 transition-colors md:min-h-[36px] md:gap-1.5 md:rounded-lg md:px-2 md:py-1.5 {isSelected
						? 'bg-[var(--notes-accent-selected)] text-[var(--notes-text)]'
						: 'text-[var(--notes-text)] hover:bg-[var(--notes-hover)]'}"
				>
					<button
						type="button"
						onclick={() => onSelectNote(item.id)}
						onmouseenter={() => onPrefetchNote?.(item.id)}
						onfocus={() => onPrefetchNote?.(item.id)}
						class="flex min-w-0 flex-1 items-center gap-3 text-left md:gap-2 {isNoteMenuOpen
							? 'md:pr-7'
							: 'md:group-focus-within:pr-7 md:group-hover:pr-7'}"
					>
						{#if item.isPinned}
							<PinIcon class="h-5 w-5 shrink-0 text-[var(--notes-accent)] md:h-3.5 md:w-3.5" solid={true} />
						{:else}
							<FileTextIcon class="h-5.5 w-5.5 shrink-0 text-[var(--notes-text-muted)] md:h-4 md:w-4" />
						{/if}
						<span class="min-w-0 flex-1 truncate text-[17px] md:text-sm {isSelected ? 'font-medium' : ''}">
							{noteLabel}
						</span>
					</button>

					<button
						type="button"
						onclick={(e) => {
							e.stopPropagation();
							onOpenNoteMenu(item, e.currentTarget);
						}}
						title={`Options for ${noteLabel}`}
						aria-label={`Options for ${noteLabel}`}
						aria-haspopup="menu"
						aria-expanded={isNoteMenuOpen}
						class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition md:absolute md:top-1/2 md:right-1.5 md:h-7 md:w-7 md:-translate-y-1/2 {isNoteMenuOpen
							? 'bg-black/10 text-[var(--notes-text)] opacity-100 md:pointer-events-auto dark:bg-white/15'
							: 'text-[var(--notes-text-muted)] hover:bg-black/10 hover:text-[var(--notes-text)] md:pointer-events-none md:opacity-0 md:group-focus-within:pointer-events-auto md:group-focus-within:opacity-100 md:group-hover:pointer-events-auto md:group-hover:opacity-100 dark:hover:bg-white/10'}"
					>
						<MoreHorizontalIcon class="h-5 w-5 md:h-4 md:w-4" />
					</button>
				</div>
			{/each}

			{#if children.length === 0 && folderNotes.length === 0}
				<div class="px-3 py-2 text-[15px] italic text-[var(--notes-text-muted)] md:px-2 md:py-1 md:text-[13px]">
					Empty folder
				</div>
			{/if}
		</div>
	{/if}
</div>
