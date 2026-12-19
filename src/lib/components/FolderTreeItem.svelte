<script lang="ts">
	import { slide } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import type { FolderDTO, NoteDTO } from '#lib/types.ts';
	import { formatShortDate } from '#lib/dates.ts';
	import {
		ChevronRightIcon,
		ComposeIcon,
		FileTextIcon,
		FolderIcon,
		FolderPlusIcon,
		PencilIcon,
		PinIcon,
		TrashIcon
	} from '#lib/icons/index.ts';
	import Self from './FolderTreeItem.svelte';

	interface Props {
		folder: FolderDTO;
		depth?: number;
		childrenMap: Map<string | null, FolderDTO[]>;
		notesByFolderMap: Map<string, NoteDTO[]>;
		noteCountMap: Map<string, number>;
		activeFolderId: string | null;
		selectedNoteId: string | null;
		expandedIds: Set<string>;
		onToggleExpand: (folderId: string) => void;
		onSelectNote: (noteId: string) => void;
		onCreateNoteInFolder: (folderId: string) => void;
		onStartCreateSubfolder: (parentId: string) => void;
		onRename: (folderId: string, newName: string) => Promise<void>;
		onDelete: (folder: FolderDTO) => void;
		onTogglePinNote: (note: NoteDTO) => void;
		onDeleteNote: (note: NoteDTO) => void;
	}

	let {
		folder,
		depth = 0,
		childrenMap,
		notesByFolderMap,
		noteCountMap,
		activeFolderId,
		selectedNoteId,
		expandedIds,
		onToggleExpand,
		onSelectNote,
		onCreateNoteInFolder,
		onStartCreateSubfolder,
		onRename,
		onDelete,
		onTogglePinNote,
		onDeleteNote
	}: Props = $props();

	let children = $derived(childrenMap.get(folder.id) ?? []);
	let folderNotes = $derived(notesByFolderMap.get(folder.id) ?? []);
	let isExpanded = $derived(expandedIds.has(folder.id));
	let isActiveFolder = $derived(activeFolderId === folder.id);
	let count = $derived(noteCountMap.get(folder.id) ?? 0);

	let editing = $state(false);
	let draftName = $state('');
	let renameInput: HTMLInputElement | undefined = $state();

	function startRename(e: MouseEvent) {
		e.stopPropagation();
		if (folder.isDefault) return;
		draftName = folder.name;
		editing = true;
		queueMicrotask(() => {
			renameInput?.focus();
			renameInput?.select();
		});
	}

	async function commitRename() {
		if (!editing) return;
		const trimmed = draftName.trim();
		editing = false;
		if (trimmed && trimmed !== folder.name) {
			await onRename(folder.id, trimmed);
		}
	}

	function cancelRename() {
		editing = false;
		draftName = folder.name;
	}
</script>

<div>
	<!-- Folder Row -->
	<div
		class="group relative flex min-h-[44px] items-center gap-1.5 rounded-xl px-2 py-2 text-base transition-colors select-none md:min-h-[36px] md:rounded-lg md:py-1.5 md:text-[14.5px] {isActiveFolder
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
			class="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--notes-text-muted)] transition hover:text-[var(--notes-text)] md:h-5 md:w-5"
			aria-label={isExpanded ? `Collapse ${folder.name}` : `Expand ${folder.name}`}
		>
			<ChevronRightIcon
				class="h-4 w-4 transition-transform duration-150 md:h-3.5 md:w-3.5 {isExpanded ? 'rotate-90' : ''}"
			/>
		</button>

		{#if editing}
			<div class="flex min-w-0 flex-1 items-center gap-2">
				<FolderIcon class="h-5 w-5 shrink-0 text-[var(--notes-accent)] md:h-4.5 md:w-4.5" />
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
					class="min-w-0 flex-1 rounded border border-[var(--notes-accent)] bg-[var(--notes-editor)] px-1.5 py-0.5 text-base text-[var(--notes-text)] outline-none md:text-sm"
					aria-label="Rename folder"
				/>
			</div>
		{:else}
			<button
				type="button"
				onclick={() => onToggleExpand(folder.id)}
				ondblclick={startRename}
				class="flex min-w-0 flex-1 items-center gap-2.5 text-left md:gap-2"
			>
				<FolderIcon class="h-5 w-5 shrink-0 text-[var(--notes-accent)] md:h-4.5 md:w-4.5" />
				<span class="truncate font-medium">{folder.name}</span>
			</button>

			<span
				class="ml-1 shrink-0 text-sm tabular-nums text-[var(--notes-text-muted)] transition-opacity group-focus-within:opacity-0 group-hover:opacity-0 md:text-xs"
			>
				{count}
			</span>

			<!-- Floating hover quick actions (zero layout shift) -->
			<div
				class="pointer-events-none absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-0.5 rounded-md bg-[var(--notes-editor)]/90 px-0.5 py-0.5 opacity-0 shadow-xs backdrop-blur-xs transition-opacity group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100"
			>
				<button
					type="button"
					onclick={(e) => {
						e.stopPropagation();
						onCreateNoteInFolder(folder.id);
					}}
					title={`New note in ${folder.name}`}
					aria-label={`New note in ${folder.name}`}
					class="rounded p-1.5 text-[var(--notes-text-secondary)] transition hover:bg-black/10 hover:text-[var(--notes-accent)] md:p-1 dark:hover:bg-white/10"
				>
					<ComposeIcon class="h-4.5 w-4.5 md:h-4 md:w-4" />
				</button>

				{#if !folder.isDefault}
					<button
						type="button"
						onclick={(e) => {
							e.stopPropagation();
							onStartCreateSubfolder(folder.id);
						}}
						title={`New subfolder in ${folder.name}`}
						aria-label={`New subfolder in ${folder.name}`}
						class="rounded p-1.5 text-[var(--notes-text-secondary)] transition hover:bg-black/10 hover:text-[var(--notes-text)] md:p-1 dark:hover:bg-white/10"
					>
						<FolderPlusIcon class="h-4.5 w-4.5 md:h-4 md:w-4" strokeWidth={2} />
					</button>
					<button
						type="button"
						onclick={startRename}
						title="Rename folder"
						aria-label={`Rename ${folder.name}`}
						class="rounded p-1.5 text-[var(--notes-text-secondary)] transition hover:bg-black/10 hover:text-[var(--notes-text)] md:p-1 dark:hover:bg-white/10"
					>
						<PencilIcon class="h-4.5 w-4.5 md:h-4 md:w-4" />
					</button>
					<button
						type="button"
						onclick={(e) => {
							e.stopPropagation();
							onDelete(folder);
						}}
						title="Delete folder"
						aria-label={`Delete ${folder.name}`}
						class="rounded p-1.5 text-[var(--notes-text-secondary)] transition hover:bg-red-500/15 hover:text-[var(--notes-danger)] md:p-1"
					>
						<TrashIcon class="h-4.5 w-4.5 md:h-4 md:w-4" strokeWidth={2} />
					</button>
				{/if}
			</div>
		{/if}
	</div>

	<!-- Expanded Children: Nested Subfolders + Notes inside this folder -->
	{#if isExpanded}
		<div
			transition:slide={{ duration: 180, easing: cubicOut }}
			role="group"
			class="mt-1 ml-4 space-y-1 border-l border-black/[0.11] pl-2.5 md:mt-0.5 md:ml-3.5 md:space-y-0.5 md:pl-2 dark:border-white/[0.13]"
		>
			{#each children as child (child.id)}
				<Self
					folder={child}
					depth={depth + 1}
					{childrenMap}
					{notesByFolderMap}
					{noteCountMap}
					{activeFolderId}
					{selectedNoteId}
					{expandedIds}
					{onToggleExpand}
					{onSelectNote}
					{onCreateNoteInFolder}
					{onStartCreateSubfolder}
					{onRename}
					{onDelete}
					{onTogglePinNote}
					{onDeleteNote}
				/>
			{/each}

			{#each folderNotes as item (item.id)}
				{@const isSelected = selectedNoteId === item.id}
				<div
					class="group relative flex min-h-[44px] items-center gap-2 rounded-xl px-2.5 py-2 transition-colors md:min-h-[36px] md:gap-1.5 md:rounded-lg md:px-2 md:py-1.5 {isSelected
						? 'bg-[var(--notes-accent-selected)] text-[var(--notes-text)]'
						: 'text-[var(--notes-text)] hover:bg-[var(--notes-hover)]'}"
				>
					<button
						type="button"
						onclick={() => onSelectNote(item.id)}
						class="flex min-w-0 flex-1 items-center gap-2.5 text-left md:gap-2"
					>
						{#if item.isPinned}
							<PinIcon class="h-4 w-4 shrink-0 text-[var(--notes-accent)] md:h-3.5 md:w-3.5" solid={true} />
						{:else}
							<FileTextIcon class="h-4.5 w-4.5 shrink-0 text-[var(--notes-text-muted)] md:h-4 md:w-4" />
						{/if}
						<span class="min-w-0 flex-1 truncate text-base md:text-sm {isSelected ? 'font-medium' : ''}">
							{item.title.trim() || 'New Note'}
						</span>
						<span
							class="shrink-0 text-xs text-[var(--notes-text-muted)] transition-opacity group-focus-within:opacity-0 group-hover:opacity-0"
						>
							{formatShortDate(item.updatedAt)}
						</span>
					</button>

					<div
						class="pointer-events-none absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-0.5 rounded-md bg-[var(--notes-editor)]/90 px-0.5 py-0.5 opacity-0 shadow-xs backdrop-blur-xs transition-opacity group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100"
					>
						<button
							type="button"
							onclick={(e) => {
								e.stopPropagation();
								onTogglePinNote(item);
							}}
							title={item.isPinned ? 'Unpin note' : 'Pin note'}
							aria-label={item.isPinned ? 'Unpin note' : 'Pin note'}
							class="rounded p-1.5 transition hover:bg-black/10 md:p-1 dark:hover:bg-white/10 {item.isPinned
								? 'text-[var(--notes-accent)]'
								: 'text-[var(--notes-text-secondary)]'}"
						>
							<PinIcon class="h-4 w-4 md:h-3.5 md:w-3.5" strokeWidth={2} filled={item.isPinned} />
						</button>
						<button
							type="button"
							onclick={(e) => {
								e.stopPropagation();
								onDeleteNote(item);
							}}
							title="Move to Recently Deleted"
							aria-label={`Delete ${item.title.trim() || 'note'}`}
							class="rounded p-1.5 text-[var(--notes-text-secondary)] transition hover:bg-red-500/15 hover:text-[var(--notes-danger)] md:p-1"
						>
							<TrashIcon class="h-4 w-4 md:h-3.5 md:w-3.5" strokeWidth={2} />
						</button>
					</div>
				</div>
			{/each}

			{#if children.length === 0 && folderNotes.length === 0}
				<div class="px-2.5 py-1.5 text-sm italic text-[var(--notes-text-muted)] md:px-2 md:py-1 md:text-[13px]">
					Empty folder
				</div>
			{/if}
		</div>
	{/if}
</div>
