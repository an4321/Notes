<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import type { EditorMode, FolderDTO, NoteDTO } from '#lib/types.ts';
	import { daysRemainingInTrash, formatFullDate } from '#lib/dates.ts';
	import { countWords, renderMarkdown, type FormatAction } from '#lib/markdown.ts';
	import { FileTextIcon, SidebarToggleIcon } from '#lib/icons/index.ts';
	import CodeMirrorEditor from './CodeMirrorEditor.svelte';
	import FormatDock from './editor/FormatDock.svelte';
	import MobileBottomBar from './editor/MobileBottomBar.svelte';
	import MoveNoteModal from './editor/MoveNoteModal.svelte';
	import NoteViewMode from './editor/NoteViewMode.svelte';
	import { getVimBadge } from './editor/formatConfig.ts';

	interface Props {
		note: NoteDTO | null;
		noteLoading?: boolean;
		noteLoadError?: boolean;
		folders: FolderDTO[];
		mode: EditorMode;
		saveState: 'saved' | 'saving' | 'error';
		sidebarOpen: boolean;
		vimEnabled: boolean;
		autoFocusEditor?: boolean;
		onToggleSidebar: () => void;
		onOpenMobileSidebar: () => void;
		onModeChange: (mode: EditorMode) => void;
		onTitleChange: (title: string) => void;
		onContentChange: (content: string) => void;
		onRetryLoad?: () => void;
		onSaveNow: () => void;
		onMoveFolder: (folderId: string) => void;
		onTogglePin: () => void;
		onDelete: () => void;
		onRestore: () => void;
		onPermanentDelete: () => void;
		onCreateNote: () => void;
		onNotify: (message: string, duration?: number) => void;
	}

	let {
		note,
		noteLoading = false,
		noteLoadError = false,
		folders,
		mode,
		saveState,
		sidebarOpen,
		vimEnabled,
		autoFocusEditor = true,
		onToggleSidebar,
		onOpenMobileSidebar,
		onModeChange,
		onTitleChange,
		onContentChange,
		onRetryLoad,
		onSaveNow,
		onMoveFolder,
		onTogglePin,
		onDelete,
		onRestore,
		onPermanentDelete,
		onCreateNote,
		onNotify
	}: Props = $props();

	const COLLAPSED_STORAGE_KEY = 'magpie-collapsed-headings';

	let cmEditorRef: CodeMirrorEditor | undefined = $state();
	let titleInputEl: HTMLInputElement | undefined = $state();
	let vimPanelHostEl: HTMLDivElement | undefined = $state();
	let moveModalOpen = $state(false);
	let mobileActionsOpen = $state(false);
	let vimStatus = $state('NORMAL');

	let collapsedFoldIds = $state<Set<string>>(new Set());
	const collapsedByNote = new Map<string, Set<string>>();
	let storageLoaded = false;
	let loadedNoteId: string | null = null;

	let isTrashed = $derived(Boolean(note?.deletedAt));
	let isViewMode = $derived(mode === 'view');
	let stats = $state(untrack(() => (note ? countWords(note.title, note.content) : { words: 0, chars: 0 })));
	let lastStatsNoteId: string | null = untrack(() => note?.id ?? null);
	let trashedHtml = $derived(note && isTrashed && !noteLoading ? renderMarkdown(note.content) : '');
	let vimBadge = $derived(getVimBadge(vimStatus));

	// Debounce word counting during rapid typing; update immediately on note switch or load finish
	$effect(() => {
		const id = note?.id ?? null;
		const title = note?.title ?? '';
		const content = note?.content ?? '';
		const loading = noteLoading;

		if (!id || loading) {
			stats = { words: 0, chars: 0 };
			lastStatsNoteId = null;
			return;
		}

		if (id !== lastStatsNoteId) {
			lastStatsNoteId = id;
			stats = countWords(title, content);
			return;
		}

		const timer = setTimeout(() => {
			stats = countWords(title, content);
		}, 220);

		return () => clearTimeout(timer);
	});

	let currentFolderName = $derived.by(() => {
		if (!note) return '';
		const matched = folders.find((f) => f.id === note.folderId);
		if (matched) return matched.name;
		return folders.find((f) => f.isDefault)?.name ?? 'Notes';
	});

	function loadCollapsedStorage() {
		if (storageLoaded) return;
		storageLoaded = true;
		try {
			const raw = localStorage.getItem(COLLAPSED_STORAGE_KEY);
			if (!raw) return;
			const parsed = JSON.parse(raw) as Record<string, unknown>;
			if (!parsed || typeof parsed !== 'object') return;
			for (const [noteId, value] of Object.entries(parsed)) {
				if (Array.isArray(value)) {
					const ids: string[] = [];
					for (const v of value) {
						if (typeof v === 'number' && Number.isInteger(v) && v >= 0) {
							ids.push(`h:${v}`);
						} else if (typeof v === 'string' && /^(h|p):\d+$/.test(v)) {
							ids.push(v);
						}
					}
					if (ids.length > 0) {
						collapsedByNote.set(noteId, new Set(ids));
					}
				}
			}
		} catch {
			// ignore malformed storage
		}
	}

	function saveCollapsedStorage() {
		try {
			const out: Record<string, string[]> = {};
			for (const [noteId, set] of collapsedByNote.entries()) {
				if (set.size > 0) {
					out[noteId] = Array.from(set).sort();
				}
			}
			localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify(out));
		} catch {
			// ignore storage errors
		}
	}

	function handleCollapsedChange(nextIds: Set<string>) {
		const copy = new Set(nextIds);
		collapsedFoldIds = copy;
		if (note) {
			if (copy.size > 0) {
				collapsedByNote.set(note.id, copy);
			} else {
				collapsedByNote.delete(note.id);
			}
			saveCollapsedStorage();
		}
	}

	function toggleViewFold(foldId: string) {
		const next = new Set(collapsedFoldIds);
		if (next.has(foldId)) {
			next.delete(foldId);
		} else {
			next.add(foldId);
		}
		handleCollapsedChange(next);
	}

	onMount(() => {
		loadCollapsedStorage();
		if (note) {
			collapsedFoldIds = new Set(collapsedByNote.get(note.id) ?? []);
		}
	});

	$effect(() => {
		const noteId = note?.id ?? null;
		untrack(() => {
			if (noteId === loadedNoteId) return;
			loadedNoteId = noteId;
			loadCollapsedStorage();
			collapsedFoldIds = noteId ? new Set(collapsedByNote.get(noteId) ?? []) : new Set();
			mobileActionsOpen = false;
		});
	});

	$effect(() => {
		if (mode !== 'view') {
			mobileActionsOpen = false;
		}
	});

	async function enterEditAtTitle() {
		if (isTrashed) return;
		if (typeof window !== 'undefined' && window.getSelection()?.toString().length) return;
		onModeChange('edit');
		await tick();
		titleInputEl?.focus();
	}

	async function enterEditAtBlock(startLine: number) {
		if (isTrashed) return;
		onModeChange('edit');
		await tick();
		cmEditorRef?.focus({ line: startLine }, { center: true });
	}

	async function enterEditAtBottom() {
		if (isTrashed) return;
		onModeChange('edit');
		await tick();
		cmEditorRef?.focus('end', { center: true });
	}

	async function runFormat(action: FormatAction) {
		if (!note || isTrashed) return;
		if (isViewMode) {
			onModeChange('edit');
			await tick();
		}
		cmEditorRef?.applyFormat(action);
	}

	function selectMoveDestination(folderId: string) {
		moveModalOpen = false;
		if (note && note.folderId !== folderId) {
			onMoveFolder(folderId);
		}
	}

	async function shareOrExportNote() {
		if (!note) return;
		const title = note.title.trim() || 'Untitled Note';
		const fileContent = note.title.trim() ? `# ${title}\n\n${note.content}` : note.content;

		if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
			try {
				await navigator.share({ title, text: fileContent });
				return;
			} catch (err) {
				if (err instanceof DOMException && err.name === 'AbortError') return;
			}
		}

		const safeTitle = title
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-|-$/g, '');
		const blob = new Blob([fileContent], { type: 'text/markdown;charset=utf-8' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = `${safeTitle || 'note'}.md`;
		a.click();
		URL.revokeObjectURL(url);
	}

	export function focusEditor() {
		if (!note || isTrashed || isViewMode) return;
		cmEditorRef?.focusCurrent();
	}

	export function focusTitle() {
		if (!note || isTrashed || isViewMode) return;
		titleInputEl?.focus();
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape') {
			if (moveModalOpen) moveModalOpen = false;
			if (mobileActionsOpen) mobileActionsOpen = false;
		}
	}}
/>

<main class="relative flex h-full min-w-0 flex-1 flex-col bg-[var(--notes-editor)]" aria-label="Note editor">
	<!-- Top Safe-Area Cap (prevents scrolled content from sitting behind iOS/iPadOS PWA status bar / top blur) -->
	<div
		class="h-[env(safe-area-inset-top)] shrink-0 {isTrashed
			? 'bg-[var(--notes-accent-soft)]'
			: 'bg-[var(--notes-editor)]'}"
		aria-hidden="true"
	></div>

	<!-- Subtle Desktop Floating Sidebar Toggle (top-left, no top bar) -->
	<button
		type="button"
		onclick={onToggleSidebar}
		title={sidebarOpen ? 'Hide sidebar (⌘\\)' : 'Show sidebar (⌘\\)'}
		aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
		class="absolute top-[calc(0.875rem+env(safe-area-inset-top))] left-3.5 z-20 hidden h-8 w-8 items-center justify-center rounded-lg text-[var(--notes-text-muted)] transition hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)] md:inline-flex"
	>
		<SidebarToggleIcon class="h-4.5 w-4.5" />
	</button>

	{#if !note}
		<!-- Empty Editor State -->
		<div class="flex flex-1 flex-col items-center justify-center px-6 text-center">
			<div
				class="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--notes-surface)] text-[var(--notes-accent)]"
			>
				<FileTextIcon class="h-7 w-7" strokeWidth={1.6} lines={true} />
			</div>
			<h3 class="text-base font-semibold text-[var(--notes-text)]">No Note Selected</h3>
			<p class="mt-1 max-w-xs text-sm text-[var(--notes-text-secondary)]">
				Pick a note from the list or start a fresh Markdown note.
			</p>
			<button
				type="button"
				onclick={onCreateNote}
				class="mt-4 rounded-lg bg-[var(--notes-accent)] px-4 py-2 text-sm font-semibold text-[var(--notes-accent-foreground)] shadow-xs transition hover:bg-[var(--notes-accent-hover)]"
			>
				Create New Note
			</button>
		</div>
	{:else if isTrashed}
		<!-- Recently Deleted Read-Only Banner & View -->
		<div
			class="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--notes-border)] bg-[var(--notes-accent-soft)] px-5 py-3 text-sm"
		>
			<div class="text-[var(--notes-text)]">
				<span class="font-semibold">Recently Deleted</span>
				<span class="ml-1.5 text-[var(--notes-text-secondary)]">
					— {note.deletedAt ? daysRemainingInTrash(note.deletedAt) : 30} days remaining before permanent removal.
				</span>
			</div>
			<div class="flex items-center gap-2">
				<button
					type="button"
					onclick={onRestore}
					class="rounded-lg bg-[var(--notes-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--notes-accent-foreground)] transition hover:bg-[var(--notes-accent-hover)]"
				>
					Recover Note
				</button>
				<button
					type="button"
					onclick={onPermanentDelete}
					class="rounded-lg border border-[var(--notes-danger)]/30 bg-[var(--notes-danger-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--notes-danger)] transition hover:bg-[var(--notes-danger)]/20"
				>
					Delete Permanently
				</button>
			</div>
		</div>

		<div class="flex-1 overflow-y-auto pt-9 pr-[calc(2rem+env(safe-area-inset-right))] pb-6 pl-[calc(2rem+env(safe-area-inset-left))] md:pt-10 md:pr-[calc(3.5rem+env(safe-area-inset-right))] md:pb-7 md:pl-[calc(3.5rem+env(safe-area-inset-left))]">
			<div class="mx-auto max-w-3xl">
				<p class="mb-4 text-center text-xs text-[var(--notes-text-muted)]">
					Deleted {note.deletedAt ? formatFullDate(note.deletedAt) : ''}
				</p>
				<h1 class="mb-5 text-[1.65rem] leading-tight font-bold tracking-tight text-[var(--notes-text)] md:text-[1.95rem]">
					{note.title.trim() || 'Untitled Note'}
				</h1>
				{#if noteLoading}
					<div
						role="status"
						aria-label="Loading note content"
						class="flex flex-col items-center justify-center gap-3 py-14 text-sm text-[var(--notes-text-muted)] select-none"
					>
						<span
							class="h-5 w-5 animate-spin rounded-full border-2 border-[var(--notes-border)] border-t-[var(--notes-accent)]"
							aria-hidden="true"
						></span>
						<span>Loading note…</span>
					</div>
				{:else if noteLoadError}
					<div class="flex flex-col items-center justify-center gap-3 py-14 text-center text-sm text-[var(--notes-text-secondary)]">
						<span>Could not load note content.</span>
						{#if onRetryLoad}
							<button
								type="button"
								onclick={onRetryLoad}
								class="rounded-lg bg-[var(--notes-accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--notes-accent-foreground)] transition hover:bg-[var(--notes-accent-hover)]"
							>
								Retry
							</button>
						{/if}
					</div>
				{:else}
					<div class="notes-markdown opacity-85">
						{@html trashedHtml}
					</div>
				{/if}
			</div>
		</div>
	{:else}
		<!-- Unified Single-Pane Canvas (CodeMirror 6 Live Preview OR Clean View Mode) -->
		<div class="flex-1 overflow-y-auto pt-9 pr-[calc(2rem+env(safe-area-inset-right))] pb-5 pl-[calc(2rem+env(safe-area-inset-left))] md:pt-10 md:pr-[calc(3.5rem+env(safe-area-inset-right))] md:pb-6 md:pl-[calc(3.5rem+env(safe-area-inset-left))]">
			<div class="mx-auto flex min-h-full max-w-3xl flex-col">
				<!-- Centered Apple Notes Metadata -->
				<div
					class="mb-4 flex flex-wrap items-center justify-center gap-2 text-sm text-[var(--notes-text-muted)] md:text-[13px]"
				>
					<span>{formatFullDate(note.updatedAt)}</span>
					{#if !noteLoading && !noteLoadError}
						<span>·</span>
						<span>{stats.words} {stats.words === 1 ? 'word' : 'words'}</span>
					{/if}
					{#if noteLoading || saveState === 'saving' || saveState === 'error'}
						<span>·</span>
						<span class="inline-flex items-center gap-1">
							{#if noteLoading}
								<span class="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--notes-accent)]"></span>
								Loading…
							{:else if saveState === 'saving'}
								<span class="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--notes-accent)]"></span>
								Saving
							{:else}
								<button
									type="button"
									onclick={onSaveNow}
									class="text-[var(--notes-danger)] hover:underline"
								>
									Save failed — Retry
								</button>
							{/if}
						</span>
					{/if}
				</div>

				<!-- Title -->
				{#if isViewMode}
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
					<h1
						onclick={enterEditAtTitle}
						class="mb-5 cursor-text text-[1.65rem] leading-tight font-bold tracking-tight text-[var(--notes-text)] md:text-[1.95rem]"
					>
						{note.title.trim() || 'Untitled Note'}
					</h1>
				{:else}
					<input
						bind:this={titleInputEl}
						type="text"
						value={note.title}
						oninput={(e) => onTitleChange(e.currentTarget.value)}
						onkeydown={(e) => {
							if (e.key === 'Enter') {
								e.preventDefault();
								cmEditorRef?.startFirstPoint();
							} else if (e.key === 'ArrowDown') {
								e.preventDefault();
								cmEditorRef?.focus('start');
							}
						}}
						placeholder="Title"
						aria-label="Note title"
						spellcheck={true}
						class="mb-5 w-full border-0 bg-transparent p-0 text-[1.65rem] leading-tight font-bold tracking-tight text-[var(--notes-text)] placeholder-[var(--notes-text-muted)] outline-none md:text-[1.95rem]"
					/>
				{/if}

				{#if noteLoading}
					<div
						role="status"
						aria-label="Loading note content"
						class="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-sm text-[var(--notes-text-muted)] select-none"
					>
						<span
							class="h-5 w-5 animate-spin rounded-full border-2 border-[var(--notes-border)] border-t-[var(--notes-accent)]"
							aria-hidden="true"
						></span>
						<span>Loading note…</span>
					</div>
				{:else if noteLoadError}
					<div class="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center text-sm text-[var(--notes-text-secondary)]">
						<span>Could not load note content.</span>
						{#if onRetryLoad}
							<button
								type="button"
								onclick={onRetryLoad}
								class="rounded-lg bg-[var(--notes-accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--notes-accent-foreground)] transition hover:bg-[var(--notes-accent-hover)]"
							>
								Retry
							</button>
						{/if}
					</div>
				{:else if isViewMode}
					<NoteViewMode
						content={note.content}
						{isTrashed}
						{collapsedFoldIds}
						onToggleFold={toggleViewFold}
						{onContentChange}
						onEnterEditAtBlock={(startLine) => void enterEditAtBlock(startLine)}
						onEnterEditAtBottom={() => void enterEditAtBottom()}
					/>
				{:else}
					<!-- CodeMirror 6 Obsidian-Style Live Preview Editor (full multi-line select + optional Vim) -->
					<div class="flex flex-1 flex-col" aria-label="Live preview Markdown editor">
						<CodeMirrorEditor
							bind:this={cmEditorRef}
							noteId={note.id}
							value={note.content}
							{collapsedFoldIds}
							{vimEnabled}
							autoFocus={autoFocusEditor}
							panelContainerEl={vimPanelHostEl}
							onChange={onContentChange}
							onCollapsedChange={handleCollapsedChange}
							onVimModeChange={(m) => (vimStatus = m)}
							onVimNotification={onNotify}
							onSaveCommand={onSaveNow}
						/>

						<!-- Clickable blank space below editor focuses end of note -->
						<!-- svelte-ignore a11y_click_events_have_key_events -->
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div
							onclick={() => cmEditorRef?.focus('end')}
							class="min-h-[calc(60vh+var(--keyboard-offset))] flex-1 cursor-text pb-[calc(7rem+env(safe-area-inset-bottom,0px)+var(--keyboard-offset))]"
							aria-hidden="true"
						></div>
					</div>
				{/if}
			</div>
		</div>

		{#if !isViewMode}
			<FormatDock
				{note}
				{vimEnabled}
				{vimStatus}
				{vimBadge}
				{onModeChange}
				onFormat={(action) => void runFormat(action)}
				onOpenMoveModal={() => (moveModalOpen = true)}
				{onTogglePin}
				onShare={() => void shareOrExportNote()}
				{onDelete}
			/>
		{/if}
	{/if}

	<!-- Dedicated Floating Overlay for Vim :ex / /search Panels (always above the edit dock) -->
	<div
		bind:this={vimPanelHostEl}
		class="magpie-vim-panel-host pointer-events-none fixed inset-x-0 bottom-[calc(var(--mobile-bar-bottom)+3.75rem)] z-30 flex justify-center px-4 md:absolute md:bottom-[5.5rem]"
	></div>

	<MobileBottomBar
		{note}
		{isTrashed}
		{isViewMode}
		{currentFolderName}
		{vimEnabled}
		{vimStatus}
		{vimBadge}
		actionsOpen={mobileActionsOpen}
		onActionsOpenChange={(open) => (mobileActionsOpen = open)}
		{onOpenMobileSidebar}
		onOpenMoveModal={() => (moveModalOpen = true)}
		{onTogglePin}
		onShare={() => void shareOrExportNote()}
		{onDelete}
		{onRestore}
		{onPermanentDelete}
		{onCreateNote}
		{onModeChange}
		onFormat={(action) => void runFormat(action)}
	/>

	<MoveNoteModal
		open={moveModalOpen && !isTrashed}
		{note}
		{folders}
		onClose={() => (moveModalOpen = false)}
		onSelectFolder={selectMoveDestination}
	/>
</main>
