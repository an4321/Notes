<script lang="ts">
	import { slide } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import type { FolderDTO, NoteDTO } from '#lib/types.ts';
	import { formatShortDate } from '#lib/dates.ts';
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
		class="group relative flex min-h-[32px] items-center gap-1 rounded-lg px-1.5 py-1 text-[13.5px] transition-colors select-none {isActiveFolder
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
			class="flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--notes-text-muted)] transition hover:text-[var(--notes-text)]"
			aria-label={isExpanded ? `Collapse ${folder.name}` : `Expand ${folder.name}`}
		>
			<svg
				class="h-3 w-3 transition-transform duration-150 {isExpanded ? 'rotate-90' : ''}"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2.4"
				stroke-linecap="round"
				stroke-linejoin="round"
			>
				<path d="m9 18 6-6-6-6" />
			</svg>
		</button>

		{#if editing}
			<div class="flex min-w-0 flex-1 items-center gap-1.5">
				<svg
					class="h-4 w-4 shrink-0 text-[var(--notes-accent)]"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="1.8"
					stroke-linecap="round"
					stroke-linejoin="round"
				>
					<path
						d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"
					/>
				</svg>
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
					class="min-w-0 flex-1 rounded border border-[var(--notes-accent)] bg-[var(--notes-editor)] px-1.5 py-0.5 text-[13px] text-[var(--notes-text)] outline-none"
					aria-label="Rename folder"
				/>
			</div>
		{:else}
			<button
				type="button"
				onclick={() => onToggleExpand(folder.id)}
				ondblclick={startRename}
				class="flex min-w-0 flex-1 items-center gap-2 text-left"
			>
				<svg
					class="h-4 w-4 shrink-0 text-[var(--notes-accent)]"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="1.8"
					stroke-linecap="round"
					stroke-linejoin="round"
				>
					<path
						d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"
					/>
				</svg>
				<span class="truncate font-medium">{folder.name}</span>
			</button>

			<span
				class="ml-1 shrink-0 text-xs tabular-nums text-[var(--notes-text-muted)] transition-opacity group-focus-within:opacity-0 group-hover:opacity-0"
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
					class="rounded p-1 text-[var(--notes-text-secondary)] transition hover:bg-black/10 hover:text-[var(--notes-accent)] dark:hover:bg-white/10"
				>
					<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
						<path d="M12 20h9" />
						<path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z" />
					</svg>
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
						class="rounded p-1 text-[var(--notes-text-secondary)] transition hover:bg-black/10 hover:text-[var(--notes-text)] dark:hover:bg-white/10"
					>
						<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
							<path d="M12 10v6M9 13h6" />
							<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
						</svg>
					</button>
					<button
						type="button"
						onclick={startRename}
						title="Rename folder"
						aria-label={`Rename ${folder.name}`}
						class="rounded p-1 text-[var(--notes-text-secondary)] transition hover:bg-black/10 hover:text-[var(--notes-text)] dark:hover:bg-white/10"
					>
						<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
							<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
						</svg>
					</button>
					<button
						type="button"
						onclick={(e) => {
							e.stopPropagation();
							onDelete(folder);
						}}
						title="Delete folder"
						aria-label={`Delete ${folder.name}`}
						class="rounded p-1 text-[var(--notes-text-secondary)] transition hover:bg-red-500/15 hover:text-[var(--notes-danger)]"
					>
						<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
							<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14Z" />
						</svg>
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
			class="mt-0.5 ml-3.5 space-y-0.5 border-l border-black/[0.11] pl-2 dark:border-white/[0.13]"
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
					class="group relative flex min-h-[32px] items-center gap-1.5 rounded-lg px-2 py-1 transition-colors {isSelected
						? 'bg-[var(--notes-accent-selected)] text-[var(--notes-text)]'
						: 'text-[var(--notes-text)] hover:bg-[var(--notes-hover)]'}"
				>
					<button
						type="button"
						onclick={() => onSelectNote(item.id)}
						class="flex min-w-0 flex-1 items-center gap-2 text-left"
					>
						{#if item.isPinned}
							<svg
								class="h-3 w-3 shrink-0 text-[var(--notes-accent)]"
								viewBox="0 0 24 24"
								fill="currentColor"
							>
								<path d="M16 3a1 1 0 0 1 .894.553l1.447 2.894A2 2 0 0 1 18.5 7.34V10l2.293 2.293A1 1 0 0 1 20.086 14H13v6a1 1 0 1 1-2 0v-6H3.914a1 1 0 0 1-.707-1.707L5.5 10V7.34a2 2 0 0 1 .159-.893l1.447-2.894A1 1 0 0 1 8 3h8Z" />
							</svg>
						{:else}
							<svg
								class="h-3.5 w-3.5 shrink-0 text-[var(--notes-text-muted)]"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="1.8"
							>
								<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
								<polyline points="14 2 14 8 20 8" />
							</svg>
						{/if}
						<span class="min-w-0 flex-1 truncate text-[13px] {isSelected ? 'font-medium' : ''}">
							{item.title.trim() || 'New Note'}
						</span>
						<span
							class="shrink-0 text-[11px] text-[var(--notes-text-muted)] transition-opacity group-focus-within:opacity-0 group-hover:opacity-0"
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
							class="rounded p-1 transition hover:bg-black/10 dark:hover:bg-white/10 {item.isPinned
								? 'text-[var(--notes-accent)]'
								: 'text-[var(--notes-text-secondary)]'}"
						>
							<svg
								class="h-3 w-3"
								viewBox="0 0 24 24"
								fill={item.isPinned ? 'currentColor' : 'none'}
								stroke="currentColor"
								stroke-width="2"
							>
								<path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
							</svg>
						</button>
						<button
							type="button"
							onclick={(e) => {
								e.stopPropagation();
								onDeleteNote(item);
							}}
							title="Move to Recently Deleted"
							aria-label={`Delete ${item.title.trim() || 'note'}`}
							class="rounded p-1 text-[var(--notes-text-secondary)] transition hover:bg-red-500/15 hover:text-[var(--notes-danger)]"
						>
							<svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
								<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14Z" />
							</svg>
						</button>
					</div>
				</div>
			{/each}

			{#if children.length === 0 && folderNotes.length === 0}
				<div class="px-2 py-1 text-[12px] italic text-[var(--notes-text-muted)]">
					Empty folder
				</div>
			{/if}
		</div>
	{/if}
</div>
