<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { fade, fly, scale } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import type { EditorMode, FolderDTO, NoteDTO } from '#lib/types.ts';
	import { daysRemainingInTrash, formatFullDate } from '#lib/dates.ts';
	import {
		countWords,
		parseMarkdownBlocks,
		renderMarkdown,
		renderSingleBlock,
		serializeMarkdownBlocks,
		toggleTaskLine,
		type FormatAction,
		type ParsedBlock
	} from '#lib/markdown.ts';
	import {
		CheckIcon,
		ChevronRightIcon,
		CloseIcon,
		ComposeIcon,
		FileTextIcon,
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
		SidebarToggleIcon,
		TrashIcon
	} from '#lib/icons/index.ts';
	import CodeMirrorEditor from './CodeMirrorEditor.svelte';

	interface FlatFolderOption {
		id: string;
		name: string;
		depth: number;
	}

	interface Props {
		note: NoteDTO | null;
		folders: FolderDTO[];
		mode: EditorMode;
		saveState: 'saved' | 'saving' | 'error';
		sidebarOpen: boolean;
		vimEnabled: boolean;
		onToggleSidebar: () => void;
		onOpenMobileSidebar: () => void;
		onModeChange: (mode: EditorMode) => void;
		onTitleChange: (title: string) => void;
		onContentChange: (content: string) => void;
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
		folders,
		mode,
		saveState,
		sidebarOpen,
		vimEnabled,
		onToggleSidebar,
		onOpenMobileSidebar,
		onModeChange,
		onTitleChange,
		onContentChange,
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
	let mobileActionsEl: HTMLDivElement | undefined = $state();
	let vimStatus = $state('NORMAL');

	let collapsedHeadingIndices = $state<Set<number>>(new Set());
	const collapsedByNote = new Map<string, Set<number>>();
	let storageLoaded = false;
	let loadedNoteId: string | null = null;

	let isTrashed = $derived(Boolean(note?.deletedAt));
	let isViewMode = $derived(mode === 'view');

	let fullRenderedHtml = $derived(note ? renderMarkdown(note.content) : '');
	let stats = $derived(note ? countWords(note.title, note.content) : { words: 0, chars: 0 });
	let viewBlocks = $derived<ParsedBlock[]>(note ? parseMarkdownBlocks(note.content) : []);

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
					const nums = value.filter(
						(v): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0
					);
					if (nums.length > 0) {
						collapsedByNote.set(noteId, new Set(nums));
					}
				}
			}
		} catch {
			// ignore malformed storage
		}
	}

	function saveCollapsedStorage() {
		try {
			const out: Record<string, number[]> = {};
			for (const [noteId, set] of collapsedByNote.entries()) {
				if (set.size > 0) {
					out[noteId] = Array.from(set).sort((a, b) => a - b);
				}
			}
			localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify(out));
		} catch {
			// ignore storage errors
		}
	}

	function handleCollapsedChange(nextIndices: Set<number>) {
		const copy = new Set(nextIndices);
		collapsedHeadingIndices = copy;
		if (note) {
			if (copy.size > 0) {
				collapsedByNote.set(note.id, copy);
			} else {
				collapsedByNote.delete(note.id);
			}
			saveCollapsedStorage();
		}
	}

	function toggleViewHeadingCollapse(headingIndex: number) {
		const next = new Set(collapsedHeadingIndices);
		if (next.has(headingIndex)) {
			next.delete(headingIndex);
		} else {
			next.add(headingIndex);
		}
		handleCollapsedChange(next);
	}

	onMount(() => {
		loadCollapsedStorage();
		if (note) {
			collapsedHeadingIndices = new Set(collapsedByNote.get(note.id) ?? []);
		}
	});

	// Sync collapsed heading indices when switching notes
	$effect(() => {
		const noteId = note?.id ?? null;
		untrack(() => {
			if (noteId === loadedNoteId) return;
			loadedNoteId = noteId;
			loadCollapsedStorage();
			collapsedHeadingIndices = noteId ? new Set(collapsedByNote.get(noteId) ?? []) : new Set();
			mobileActionsOpen = false;
		});
	});

	// Close mobile actions popover when leaving View mode
	$effect(() => {
		if (mode !== 'view') {
			mobileActionsOpen = false;
		}
	});

	function getHeadingLevel(block: ParsedBlock): number | null {
		if (block.kind !== 'heading') return null;
		const match = block.raw.match(/^(#{1,6})\s+/);
		return match ? match[1].length : null;
	}

	interface ViewBlockMeta {
		block: ParsedBlock;
		index: number;
		headingLevel: number | null;
		headingIndex: number | null;
		hasCollapsibleContent: boolean;
		isCollapsed: boolean;
		hidden: boolean;
	}

	let viewBlockMeta = $derived.by((): ViewBlockMeta[] => {
		const meta: ViewBlockMeta[] = [];
		let collapsedLevel: number | null = null;
		let headingCounter = 0;

		for (let i = 0; i < viewBlocks.length; i++) {
			const block = viewBlocks[i];
			const level = getHeadingLevel(block);
			const hIdx = level !== null ? headingCounter++ : null;

			if (collapsedLevel !== null) {
				if (level !== null && level <= collapsedLevel) {
					collapsedLevel = null;
				} else {
					meta.push({
						block,
						index: i,
						headingLevel: level,
						headingIndex: hIdx,
						hasCollapsibleContent: false,
						isCollapsed: false,
						hidden: true
					});
					continue;
				}
			}

			let hasCollapsibleContent = false;
			if (level !== null) {
				for (let j = i + 1; j < viewBlocks.length; j++) {
					const nextLevel = getHeadingLevel(viewBlocks[j]);
					if (nextLevel !== null && nextLevel <= level) break;
					if (viewBlocks[j].raw.trim().length > 0) {
						hasCollapsibleContent = true;
						break;
					}
				}
			}

			const isCollapsed =
				hIdx !== null && hasCollapsibleContent && collapsedHeadingIndices.has(hIdx);
			if (isCollapsed) {
				collapsedLevel = level;
			}

			meta.push({
				block,
				index: i,
				headingLevel: level,
				headingIndex: hIdx,
				hasCollapsibleContent,
				isCollapsed,
				hidden: false
			});
		}

		return meta;
	});

	function toggleViewTask(blockIndex: number) {
		if (!note || isTrashed) return;
		const nextBlocks = viewBlocks.map((b, idx) =>
			idx === blockIndex ? { ...b, raw: toggleTaskLine(b.raw, 0) } : b
		);
		onContentChange(serializeMarkdownBlocks(nextBlocks));
	}

	function getViewBlockMarginStyle(index: number): string | undefined {
		const curr = viewBlockMeta[index];
		if (!curr) return undefined;
		if (index > 0 && viewBlockMeta[index - 1]?.hidden) return undefined;
		const blankLines = curr.block.blankLinesBefore;
		if (blankLines <= 0) return undefined;
		return `margin-top: calc(${blankLines} * var(--notes-line-height))`;
	}

	function hasTextSelection(): boolean {
		return Boolean(typeof window !== 'undefined' && window.getSelection()?.toString().length);
	}

	async function enterEditAtTitle() {
		if (isTrashed || hasTextSelection()) return;
		onModeChange('edit');
		await tick();
		titleInputEl?.focus();
	}

	async function enterEditAtBlock(e: MouseEvent, blockIndex: number, blockRaw: string) {
		if (isTrashed) return;
		const target = e.target;
		if (target instanceof HTMLInputElement && target.type === 'checkbox') {
			e.stopPropagation();
			toggleViewTask(blockIndex);
			return;
		}
		if (target instanceof Element && target.closest('a, button, input')) {
			return;
		}
		if (hasTextSelection()) return;
		e.stopPropagation();
		onModeChange('edit');
		await tick();
		cmEditorRef?.focus({ searchRaw: blockRaw });
	}

	async function enterEditAtBottom(e: MouseEvent) {
		if (isTrashed) return;
		const target = e.target;
		if (target instanceof Element && target.closest('a, button, input')) {
			return;
		}
		if (hasTextSelection()) return;
		onModeChange('edit');
		await tick();
		cmEditorRef?.focus('end');
	}

	async function runFormat(action: FormatAction) {
		if (!note || isTrashed) return;
		if (isViewMode) {
			onModeChange('edit');
			await tick();
		}
		cmEditorRef?.applyFormat(action);
	}

	// Build indented folder list for Move modal
	let folderOptions = $derived.by((): FlatFolderOption[] => {
		const childrenMap = new Map<string | null, FolderDTO[]>();
		const idSet = new Set(folders.map((f) => f.id));
		for (const f of folders) {
			const parentKey = f.parentId && idSet.has(f.parentId) ? f.parentId : null;
			const list = childrenMap.get(parentKey) ?? [];
			list.push(f);
			childrenMap.set(parentKey, list);
		}
		const result: FlatFolderOption[] = [];
		const walk = (parentId: string | null, depth: number) => {
			for (const f of childrenMap.get(parentId) ?? []) {
				result.push({ id: f.id, name: f.name, depth });
				walk(f.id, depth + 1);
			}
		};
		walk(null, 0);
		return result;
	});

	let currentFolderName = $derived.by(() => {
		if (!note) return '';
		const matched = folders.find((f) => f.id === note.folderId);
		if (matched) return matched.name;
		return folders.find((f) => f.isDefault)?.name ?? 'Notes';
	});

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

	const formatGroups: Array<Array<{ action: FormatAction; title: string; shortcut?: string }>> = [
		[
			{ action: 'heading', title: 'Heading' },
			{ action: 'bold', title: 'Bold', shortcut: '⌘B' },
			{ action: 'italic', title: 'Italic', shortcut: '⌘I' },
			{ action: 'strike', title: 'Strikethrough' }
		],
		[
			{ action: 'checklist', title: 'Checklist' },
			{ action: 'bullet', title: 'Bullet List' },
			{ action: 'number', title: 'Numbered List' },
			{ action: 'quote', title: 'Quote' }
		],
		[
			{ action: 'code', title: 'Inline Code' },
			{ action: 'codeblock', title: 'Code Block' },
			{ action: 'link', title: 'Insert Link' },
			{ action: 'table', title: 'Insert Table' },
			{ action: 'hr', title: 'Section Divider' }
		]
	];

	let vimBadge = $derived.by(() => {
		if (vimStatus === 'INSERT') {
			return {
				label: 'Insert',
				pillClass:
					'border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
			};
		}
		if (vimStatus === 'VISUAL' || vimStatus === 'V-LINE' || vimStatus === 'V-BLOCK') {
			return {
				label:
					vimStatus === 'V-LINE' ? 'V-Line' : vimStatus === 'V-BLOCK' ? 'V-Block' : 'Visual',
				pillClass: 'border-purple-500/25 bg-purple-500/12 text-purple-700 dark:text-purple-300'
			};
		}
		if (vimStatus === 'REPLACE') {
			return {
				label: 'Replace',
				pillClass: 'border-red-500/25 bg-red-500/12 text-red-700 dark:text-red-300'
			};
		}
		return {
			label: 'Normal',
			pillClass: 'border-amber-500/25 bg-amber-500/12 text-amber-700 dark:text-amber-300'
		};
	});

	export function focusEditor() {
		if (!note || isTrashed || isViewMode) return;
		cmEditorRef?.focusCurrent();
	}

	const flatFormatButtons = formatGroups.flat();
</script>

<svelte:window
	onclick={(e) => {
		if (mobileActionsOpen && mobileActionsEl && !mobileActionsEl.contains(e.target as Node)) {
			mobileActionsOpen = false;
		}
	}}
	onkeydown={(e) => {
		if (e.key === 'Escape') {
			if (moveModalOpen) moveModalOpen = false;
			if (mobileActionsOpen) mobileActionsOpen = false;
		}
	}}
/>

<main class="relative flex h-full min-w-0 flex-1 flex-col bg-[var(--notes-editor)]" aria-label="Note editor">
	<!-- Mobile Top Safe-Area Cap (prevents scrolled content from sitting behind iOS status bar / top blur) -->
	<div
		class="h-[env(safe-area-inset-top)] shrink-0 md:hidden {isTrashed
			? 'bg-[var(--notes-accent-soft)]'
			: 'bg-[var(--notes-editor)]'}"
		aria-hidden="true"
	></div>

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
					onclick={() => (moveModalOpen = true)}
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
					onclick={shareOrExportNote}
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
			{/if}

			<!-- Apple Notes Checkmark (Done -> View Mode) / Edit Toggle -->
			{#if note && !isTrashed}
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
				class="mt-4 rounded-lg bg-[var(--notes-accent)] px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-[var(--notes-accent-hover)] dark:text-[#1c1c1e]"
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
					class="rounded-lg bg-[var(--notes-accent)] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[var(--notes-accent-hover)] dark:text-[#1c1c1e]"
				>
					Recover Note
				</button>
				<button
					type="button"
					onclick={onPermanentDelete}
					class="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-[var(--notes-danger)] transition hover:bg-red-500/20"
				>
					Delete Permanently
				</button>
			</div>
		</div>

		<div class="flex-1 overflow-y-auto py-6 pr-[calc(2rem+env(safe-area-inset-right))] pl-[calc(2rem+env(safe-area-inset-left))] md:py-7 md:pr-[calc(3.5rem+env(safe-area-inset-right))] md:pl-[calc(3.5rem+env(safe-area-inset-left))]">
			<div class="mx-auto max-w-3xl">
				<p class="mb-4 text-center text-xs text-[var(--notes-text-muted)]">
					Deleted {note.deletedAt ? formatFullDate(note.deletedAt) : ''}
				</p>
				<h1 class="mb-5 text-2xl font-bold tracking-tight text-[var(--notes-text)]">
					{note.title.trim() || 'Untitled Note'}
				</h1>
				<div class="notes-markdown opacity-85">
					{@html fullRenderedHtml}
				</div>
			</div>
		</div>
	{:else}
		<!-- Unified Single-Pane Canvas (CodeMirror 6 Live Preview OR Clean View Mode) -->
		<div class="flex-1 overflow-y-auto py-5 pr-[calc(2rem+env(safe-area-inset-right))] pl-[calc(2rem+env(safe-area-inset-left))] md:py-6 md:pr-[calc(3.5rem+env(safe-area-inset-right))] md:pl-[calc(3.5rem+env(safe-area-inset-left))]">
			<div class="mx-auto flex min-h-full max-w-3xl flex-col">
				<!-- Centered Apple Notes Metadata -->
				<div
					class="mb-4 flex flex-wrap items-center justify-center gap-2 text-xs text-[var(--notes-text-muted)] md:text-[13px]"
				>
					<span>{formatFullDate(note.updatedAt)}</span>
					<span>·</span>
					<span>{stats.words} {stats.words === 1 ? 'word' : 'words'}</span>
					<span>·</span>
					<span class="inline-flex items-center gap-1">
						{#if saveState === 'saving'}
							<span class="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--notes-accent)]"></span>
							Saving…
						{:else if saveState === 'error'}
							<span class="text-[var(--notes-danger)]">Save failed</span>
						{:else}
							Saved
						{/if}
					</span>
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
							if (e.key === 'Enter' || e.key === 'ArrowDown') {
								e.preventDefault();
								cmEditorRef?.focus('start');
							}
						}}
						placeholder="Title"
						aria-label="Note title"
						class="mb-5 w-full border-0 bg-transparent p-0 text-[1.65rem] leading-tight font-bold tracking-tight text-[var(--notes-text)] placeholder-[var(--notes-text-muted)] outline-none md:text-[1.95rem]"
					/>
				{/if}

				{#if isViewMode}
					<!-- Clean Read/View Mode: clicking any block or blank space below switches into Edit mode -->
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<div
						onclick={enterEditAtBottom}
						class="flex flex-1 cursor-text flex-col pb-[calc(7rem+env(safe-area-inset-bottom,0px)+var(--keyboard-offset))]"
						aria-label="Note view mode"
					>
						{#if !note.content.trim()}
							<div class="notes-markdown">
								{@html fullRenderedHtml}
							</div>
						{:else}
							{#each viewBlockMeta as item (item.index)}
								{#if !item.hidden}
									<div style={getViewBlockMarginStyle(item.index)}>
										{#if item.headingLevel !== null}
											<div class="group/heading relative">
												{#if item.hasCollapsibleContent && item.headingIndex !== null}
													<button
														type="button"
														onclick={(e) => {
															e.stopPropagation();
															toggleViewHeadingCollapse(item.headingIndex!);
														}}
														aria-expanded={!item.isCollapsed}
														aria-label={item.isCollapsed ? 'Expand section' : 'Collapse section'}
														class="absolute top-1/2 -left-7 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md transition hover:bg-[var(--notes-hover)] {item.isCollapsed
															? 'text-[var(--notes-accent)] opacity-100'
															: 'text-[var(--notes-text-muted)] opacity-55 hover:text-[var(--notes-text)] hover:opacity-100 group-hover/heading:opacity-100'}"
													>
														<ChevronRightIcon
															class="h-4 w-4 transition-transform duration-150 {item.isCollapsed
																? ''
																: 'rotate-90'}"
															strokeWidth={2.5}
														/>
													</button>
												{/if}
												<!-- svelte-ignore a11y_click_events_have_key_events -->
												<!-- svelte-ignore a11y_no_static_element_interactions -->
												<div
													onclick={(e) => enterEditAtBlock(e, item.index, item.block.raw)}
													class="notes-markdown live-block-preview"
												>
													{@html renderSingleBlock(item.block.raw)}
												</div>
											</div>
										{:else}
											<!-- svelte-ignore a11y_click_events_have_key_events -->
											<!-- svelte-ignore a11y_no_static_element_interactions -->
											<div
												onclick={(e) => enterEditAtBlock(e, item.index, item.block.raw)}
												class="notes-markdown live-block-preview"
											>
												{@html renderSingleBlock(item.block.raw)}
											</div>
										{/if}
									</div>
								{/if}
							{/each}
						{/if}

						<!-- Blank space below the note in View mode -->
						<div class="min-h-36 flex-1" aria-hidden="true"></div>
					</div>
				{:else}
					<!-- CodeMirror 6 Obsidian-Style Live Preview Editor (full multi-line select + optional Vim) -->
					<div class="flex flex-1 flex-col" aria-label="Live preview Markdown editor">
						<CodeMirrorEditor
							bind:this={cmEditorRef}
							noteId={note.id}
							value={note.content}
							{collapsedHeadingIndices}
							{vimEnabled}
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
							class="min-h-36 flex-1 cursor-text pb-[calc(7rem+env(safe-area-inset-bottom,0px)+var(--keyboard-offset))]"
							aria-hidden="true"
						></div>
					</div>
				{/if}
			</div>
		</div>

		<!-- Desktop Floating Bottom Markdown Actions Dock (only in Edit mode) -->
		{#if !isViewMode}
			<div
				transition:fly={{ y: 14, duration: 200, easing: cubicOut }}
				class="pointer-events-none absolute inset-x-0 bottom-5 z-20 hidden justify-center px-4 md:flex"
			>
				<div
					class="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-2xl border border-[var(--notes-border)] bg-[var(--notes-toolbar)] px-2.5 py-2 shadow-xl shadow-black/10 backdrop-blur-xl dark:shadow-black/50"
					role="toolbar"
					aria-label="Markdown formatting"
				>
					{#if vimEnabled && vimStatus}
						<span
							class="inline-flex h-9.5 min-w-[5.25rem] shrink-0 items-center justify-center rounded-xl border px-3 text-sm font-semibold transition-colors select-none {vimBadge.pillClass}"
							aria-label={`Vim ${vimBadge.label} mode`}
						>
							<span class="leading-none">{vimBadge.label}</span>
						</span>
						<div class="mx-1 h-6 w-px bg-[var(--notes-border)]" aria-hidden="true"></div>
					{/if}
					{#each formatGroups as group, groupIdx (groupIdx)}
						{#if groupIdx > 0}
							<div
								class="mx-1 hidden h-6 w-px bg-[var(--notes-border)] sm:block"
								aria-hidden="true"
							></div>
						{/if}
						{#each group as btn (btn.action)}
							<button
								type="button"
								onmousedown={(e) => {
									e.preventDefault();
									void runFormat(btn.action);
								}}
								title={btn.shortcut ? `${btn.title} (${btn.shortcut})` : btn.title}
								aria-label={btn.shortcut ? `${btn.title} (${btn.shortcut})` : btn.title}
								class="group relative flex h-10.5 w-10.5 shrink-0 items-center justify-center rounded-xl text-[var(--notes-text-secondary)] transition hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)] active:scale-95"
							>
								<!-- Floating Hover Tooltip -->
								<span
									class="pointer-events-none absolute bottom-full left-1/2 z-30 mb-2.5 hidden -translate-x-1/2 items-center gap-1.5 rounded-lg border border-[var(--notes-border)] bg-[var(--notes-editor)] px-2.5 py-1 text-xs font-medium whitespace-nowrap text-[var(--notes-text)] shadow-md group-hover:flex group-focus-visible:flex"
								>
									<span>{btn.title}</span>
									{#if btn.shortcut}
										<kbd class="text-[11px] text-[var(--notes-text-muted)]">{btn.shortcut}</kbd>
									{/if}
								</span>

								<FormatIcon action={btn.action} class="h-5.5 w-5.5" />
							</button>
						{/each}
					{/each}
				</div>
			</div>
		{/if}
	{/if}

	<!-- Dedicated Floating Overlay for Vim :ex / /search Panels (always above the edit dock) -->
	<div
		bind:this={vimPanelHostEl}
		class="magpie-vim-panel-host pointer-events-none fixed inset-x-0 bottom-[calc(var(--mobile-bar-bottom)+3.75rem)] z-30 flex justify-center px-4 md:absolute md:bottom-[5.5rem]"
	></div>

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
		<div bind:this={mobileActionsEl} class="pointer-events-auto relative min-w-0 flex-1">
			{#if mobileActionsOpen && note && !isTrashed && isViewMode}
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
							mobileActionsOpen = false;
							moveModalOpen = true;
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
							mobileActionsOpen = false;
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
							mobileActionsOpen = false;
							void shareOrExportNote();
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
							mobileActionsOpen = false;
							onDelete();
						}}
						class="flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left text-[15px] font-medium text-[var(--notes-danger)] transition active:bg-red-500/10"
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
							class="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-[var(--notes-danger)] active:bg-red-500/10"
						>
							<TrashIcon class="h-4.5 w-4.5" strokeWidth={2} />
							<span>Delete</span>
						</button>
					</div>
				{:else if isViewMode}
					<!-- View Mode Pill: Current Folder Name + Options Menu Button -->
					<div class="flex h-full w-full items-center justify-between gap-2 pr-1.5 pl-4">
						<div class="flex min-w-0 flex-1 items-center gap-2.5 text-base font-medium text-[var(--notes-text)] select-none">
							<FolderIcon class="h-5.5 w-5.5 shrink-0 text-[var(--notes-accent)]" strokeWidth={2} />
							<span class="truncate">{currentFolderName}</span>
						</div>

						<button
							type="button"
							onclick={() => (mobileActionsOpen = !mobileActionsOpen)}
							aria-expanded={mobileActionsOpen}
							aria-haspopup="menu"
							aria-label="Note options"
							class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition active:scale-95 {mobileActionsOpen
								? 'bg-[var(--notes-hover)] text-[var(--notes-accent)]'
								: 'text-[var(--notes-text-secondary)] hover:bg-[var(--notes-hover)]'}"
						>
							<MoreHorizontalIcon class="h-5.5 w-5.5" />
						</button>
					</div>
				{:else}
					<!-- Edit Mode: Optional Vim Mode Badge + Horizontally Scrollable Markdown Formatting Icons -->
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
							{#each flatFormatButtons as btn (btn.action)}
								<button
									type="button"
									onmousedown={(e) => e.preventDefault()}
									onclick={() => void runFormat(btn.action)}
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
					class="pointer-events-auto flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-[var(--notes-accent)] text-white shadow-lg shadow-black/15 transition active:scale-95 dark:text-[#1c1c1e]"
				>
					<CheckIcon class="h-5.5 w-5.5" strokeWidth={2.6} />
				</button>
			{/if}
		{:else}
			<button
				type="button"
				onclick={onCreateNote}
				aria-label="Create new note"
				class="pointer-events-auto flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-[var(--notes-accent)] text-white shadow-lg shadow-black/15 transition active:scale-95 dark:text-[#1c1c1e]"
			>
				<ComposeIcon class="h-5.5 w-5.5" strokeWidth={2.2} />
			</button>
		{/if}
	</div>

	<!-- Move Note to Folder Modal -->
	{#if moveModalOpen && note && !isTrashed}
		<div
			transition:fade={{ duration: 150 }}
			class="fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center sm:p-4"
			role="dialog"
			aria-modal="true"
			aria-labelledby="move-note-modal-title"
			tabindex="-1"
		>
			<button
				type="button"
				onclick={() => (moveModalOpen = false)}
				aria-label="Close move modal"
				class="fixed inset-0 bg-black/45 backdrop-blur-[2px]"
			></button>
			<div
				transition:scale={{ start: 0.95, duration: 180, easing: cubicOut }}
				class="relative z-10 w-full max-w-sm overflow-hidden rounded-2xl border border-[var(--notes-border)] bg-[var(--notes-editor)] shadow-2xl"
			>
				<div class="flex items-center justify-between border-b border-[var(--notes-border-subtle)] px-4 py-3.5">
					<div class="min-w-0">
						<h3 id="move-note-modal-title" class="text-base font-semibold text-[var(--notes-text)]">
							Move Note
						</h3>
						<p class="truncate text-[13px] text-[var(--notes-text-muted)]">
							{note.title.trim() || 'Untitled Note'}
						</p>
					</div>
					<button
						type="button"
						onclick={() => (moveModalOpen = false)}
						aria-label="Close move modal"
						class="rounded-lg p-1.5 text-[var(--notes-text-muted)] transition hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)]"
					>
						<CloseIcon class="h-4.5 w-4.5" />
					</button>
				</div>

				<div class="max-h-72 overflow-y-auto p-2">
					{#each folderOptions as opt (opt.id)}
						{@const isCurrent = note.folderId === opt.id}
						<button
							type="button"
							onclick={() => selectMoveDestination(opt.id)}
							class="relative flex w-full items-center gap-2.5 rounded-xl py-2.5 pr-3 text-left text-[15px] transition {isCurrent
								? 'bg-[var(--notes-accent-soft)] font-medium text-[var(--notes-text)]'
								: 'text-[var(--notes-text)] hover:bg-[var(--notes-hover)]'}"
							style="padding-left: {12 + opt.depth * 18}px"
						>
							{#each Array(opt.depth) as _, lvl (lvl)}
								<span
									class="pointer-events-none absolute top-0 bottom-0 w-px bg-black/[0.11] dark:bg-white/[0.13]"
									style="left: {18 + lvl * 18}px"
									aria-hidden="true"
								></span>
							{/each}
							<FolderIcon class="h-4.5 w-4.5 shrink-0 text-[var(--notes-accent)]" />
							<span class="min-w-0 flex-1 truncate">{opt.name}</span>
							{#if isCurrent}
								<CheckIcon class="h-4.5 w-4.5 shrink-0 text-[var(--notes-accent)]" strokeWidth={2.5} />
							{/if}
						</button>
					{/each}
				</div>
			</div>
		</div>
	{/if}
</main>
