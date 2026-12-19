<script lang="ts">
	import type { EditorMode, NoteDTO } from '#lib/types.ts';
	import {
		CheckIcon,
		FolderIcon,
		FolderMoveIcon,
		PencilIcon,
		PinIcon,
		ShareIcon,
		SidebarToggleIcon,
		TrashIcon
	} from '#lib/icons/index.ts';

	interface Props {
		note: NoteDTO | null;
		isTrashed: boolean;
		isViewMode: boolean;
		sidebarOpen: boolean;
		currentFolderName: string;
		onToggleSidebar: () => void;
		onOpenMoveModal: () => void;
		onTogglePin: () => void;
		onShare: () => void;
		onDelete: () => void;
		onModeChange: (mode: EditorMode) => void;
	}

	let {
		note,
		isTrashed,
		isViewMode,
		sidebarOpen,
		currentFolderName,
		onToggleSidebar,
		onOpenMoveModal,
		onTogglePin,
		onShare,
		onDelete,
		onModeChange
	}: Props = $props();
</script>

<!-- Desktop / iPad Top Toolbar (safe-area aware) -->
<header
	class="hidden h-[calc(3.5rem+env(safe-area-inset-top))] shrink-0 items-center justify-between gap-2 border-b border-[var(--notes-border)] bg-[var(--notes-toolbar)] pt-[env(safe-area-inset-top)] pr-[calc(0.75rem+env(safe-area-inset-right))] pl-3 backdrop-blur-md md:flex"
>
	<!-- Left toolbar controls -->
	<div class="flex items-center gap-1">
		<button
			type="button"
			onclick={onToggleSidebar}
			title={sidebarOpen ? 'Hide sidebar (⌘\\)' : 'Show sidebar (⌘\\)'}
			aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
			class="inline-flex rounded-lg p-2 text-[var(--notes-text-secondary)] transition hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)]"
		>
			<SidebarToggleIcon class="h-4.5 w-4.5" />
		</button>

		{#if note && !isTrashed}
			<div
				class="flex max-w-[220px] items-center gap-2 rounded-lg px-2 py-1 text-[13.5px] font-medium text-[var(--notes-text-secondary)] select-none"
				title={`Folder: ${currentFolderName}`}
			>
				<FolderIcon class="h-4 w-4 shrink-0 text-[var(--notes-accent)]" strokeWidth={1.9} />
				<span class="truncate">{currentFolderName}</span>
			</div>
		{/if}
	</div>

	<!-- Right toolbar actions -->
	<div class="flex items-center gap-1">
		{#if note && !isTrashed}
			<button
				type="button"
				onclick={onOpenMoveModal}
				title="Move to folder"
				aria-label="Move note to folder"
				class="rounded-lg p-2 text-[var(--notes-text-secondary)] transition hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)]"
			>
				<FolderMoveIcon class="h-4.5 w-4.5" />
			</button>

			<button
				type="button"
				onclick={onTogglePin}
				title={note.isPinned ? 'Unpin note' : 'Pin note'}
				aria-label={note.isPinned ? 'Unpin note' : 'Pin note'}
				class="rounded-lg p-2 transition hover:bg-[var(--notes-hover)] {note.isPinned
					? 'text-[var(--notes-accent)]'
					: 'text-[var(--notes-text-secondary)] hover:text-[var(--notes-text)]'}"
			>
				<PinIcon class="h-4.5 w-4.5" filled={note.isPinned} />
			</button>

			<button
				type="button"
				onclick={onShare}
				title="Share / Export Markdown (.md)"
				aria-label="Share or export note"
				class="rounded-lg p-2 text-[var(--notes-text-secondary)] transition hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)]"
			>
				<ShareIcon class="h-4.5 w-4.5" />
			</button>

			<button
				type="button"
				onclick={onDelete}
				title="Move to Recently Deleted"
				aria-label="Delete note"
				class="rounded-lg p-2 text-[var(--notes-text-secondary)] transition hover:bg-red-500/10 hover:text-[var(--notes-danger)]"
			>
				<TrashIcon class="h-4.5 w-4.5" strokeWidth={1.8} />
			</button>

			<div class="mx-1 h-4.5 w-px bg-[var(--notes-border)]" aria-hidden="true"></div>

			{#if isViewMode}
				<button
					type="button"
					onclick={() => onModeChange('edit')}
					title="Edit note"
					aria-label="Edit note"
					class="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--notes-border)] bg-[var(--notes-surface)] px-3 text-[13px] font-medium text-[var(--notes-text)] transition hover:border-[var(--notes-accent)] hover:text-[var(--notes-accent)]"
				>
					<PencilIcon class="h-4 w-4" />
					<span>Edit</span>
				</button>
			{:else}
				<button
					type="button"
					onclick={() => onModeChange('view')}
					title="Done — Open view mode"
					aria-label="Done editing (open view mode)"
					class="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--notes-accent)] text-white shadow-xs transition hover:bg-[var(--notes-accent-hover)] dark:text-[#1c1c1e]"
				>
					<CheckIcon class="h-4.5 w-4.5" strokeWidth={2.6} />
				</button>
			{/if}
		{/if}
	</div>
</header>
