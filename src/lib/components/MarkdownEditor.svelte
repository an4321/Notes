<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import type { EditorMode, FolderDTO, NoteDTO } from '#lib/types.ts';
	import { daysRemainingInTrash, formatFullDate } from '#lib/dates.ts';
	import {
		applyFormatToValue,
		classifyMarkdownBlock,
		countWords,
		parseMarkdownBlocks,
		renderMarkdown,
		renderSingleBlock,
		serializeMarkdownBlocks,
		toggleTaskLine,
		type BlockKind,
		type FormatAction
	} from '#lib/markdown.ts';

	interface FlatFolderOption {
		id: string;
		name: string;
		depth: number;
	}

	interface LiveBlock {
		id: string;
		raw: string;
		kind: BlockKind;
	}

	interface Props {
		note: NoteDTO | null;
		folders: FolderDTO[];
		mode: EditorMode;
		saveState: 'saved' | 'saving' | 'error';
		sidebarOpen: boolean;
		onToggleSidebar: () => void;
		onOpenMobileSidebar: () => void;
		onModeChange: (mode: EditorMode) => void;
		onTitleChange: (title: string) => void;
		onContentChange: (content: string) => void;
		onMoveFolder: (folderId: string) => void;
		onTogglePin: () => void;
		onDelete: () => void;
		onRestore: () => void;
		onPermanentDelete: () => void;
		onCreateNote: () => void;
	}

	let {
		note,
		folders,
		mode,
		saveState,
		sidebarOpen,
		onToggleSidebar,
		onOpenMobileSidebar,
		onModeChange,
		onTitleChange,
		onContentChange,
		onMoveFolder,
		onTogglePin,
		onDelete,
		onRestore,
		onPermanentDelete,
		onCreateNote
	}: Props = $props();

	let nextBlockSeq = 0;
	function makeBlockId(): string {
		nextBlockSeq += 1;
		return `blk-${nextBlockSeq}`;
	}

	const COLLAPSED_STORAGE_KEY = 'magpie-collapsed-headings';

	let blocks = $state<LiveBlock[]>([]);
	let activeBlockId = $state<string | null>(null);
	let activeTextarea: HTMLTextAreaElement | undefined = $state();
	let titleInputEl: HTMLInputElement | undefined = $state();
	let moveModalOpen = $state(false);
	let mobileActionsOpen = $state(false);
	let mobileActionsEl: HTMLDivElement | undefined = $state();
	let collapsedHeadingIds = $state<Set<string>>(new Set());
	const collapsedIndicesByNote = new Map<string, Set<number>>();
	let storageLoaded = false;
	let syncedNoteId: string | null = null;
	let lastEmittedContent = '';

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
					const nums = value.filter((v): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0);
					if (nums.length > 0) {
						collapsedIndicesByNote.set(noteId, new Set(nums));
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
			for (const [noteId, set] of collapsedIndicesByNote.entries()) {
				if (set.size > 0) {
					out[noteId] = Array.from(set).sort((a, b) => a - b);
				}
			}
			localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify(out));
		} catch {
			// ignore storage errors
		}
	}

	function restoreCollapsedForNote(noteId: string | null, noteBlocks: LiveBlock[]) {
		const savedIndices = noteId ? collapsedIndicesByNote.get(noteId) : undefined;
		const restored = new Set<string>();
		if (savedIndices) {
			for (const idx of savedIndices) {
				const b = noteBlocks[idx];
				if (b && b.kind === 'heading') restored.add(b.id);
			}
		}
		collapsedHeadingIds = restored;
	}

	onMount(() => {
		loadCollapsedStorage();
		if (syncedNoteId && blocks.length > 0) {
			restoreCollapsedForNote(syncedNoteId, blocks);
		}
	});

	let isTrashed = $derived(Boolean(note?.deletedAt));
	let isViewMode = $derived(mode === 'view');

	let fullRenderedHtml = $derived(note ? renderMarkdown(note.content) : '');
	let stats = $derived(note ? countWords(note.title, note.content) : { words: 0, chars: 0 });

	function getHeadingLevel(block: LiveBlock): number | null {
		if (block.kind !== 'heading') return null;
		const match = block.raw.match(/^(#{1,6})\s+/);
		return match ? match[1].length : null;
	}

	interface BlockDisplayMeta {
		block: LiveBlock;
		index: number;
		headingLevel: number | null;
		hasCollapsibleContent: boolean;
		isCollapsed: boolean;
		hidden: boolean;
	}

	let blockDisplayMeta = $derived.by((): BlockDisplayMeta[] => {
		const meta: BlockDisplayMeta[] = [];
		let collapsedLevel: number | null = null;

		for (let i = 0; i < blocks.length; i++) {
			const block = blocks[i];
			const level = getHeadingLevel(block);

			if (collapsedLevel !== null) {
				if (level !== null && level <= collapsedLevel) {
					collapsedLevel = null;
				} else {
					meta.push({
						block,
						index: i,
						headingLevel: level,
						hasCollapsibleContent: false,
						isCollapsed: false,
						hidden: true
					});
					continue;
				}
			}

			let hasCollapsibleContent = false;
			if (level !== null) {
				for (let j = i + 1; j < blocks.length; j++) {
					const nextLevel = getHeadingLevel(blocks[j]);
					if (nextLevel !== null && nextLevel <= level) break;
					if (blocks[j].raw.trim().length > 0) {
						hasCollapsibleContent = true;
						break;
					}
				}
			}

			const isCollapsed = level !== null && hasCollapsibleContent && collapsedHeadingIds.has(block.id);
			if (isCollapsed) {
				collapsedLevel = level;
			}

			meta.push({
				block,
				index: i,
				headingLevel: level,
				hasCollapsibleContent,
				isCollapsed,
				hidden: false
			});
		}

		return meta;
	});

	function persistCollapsedForCurrentNote(nextSet: Set<string>, targetBlocks: LiveBlock[] = blocks) {
		if (!note) return;
		const indices = new Set<number>();
		targetBlocks.forEach((b, idx) => {
			if (nextSet.has(b.id) && b.kind === 'heading') indices.add(idx);
		});
		if (indices.size > 0) {
			collapsedIndicesByNote.set(note.id, indices);
		} else {
			collapsedIndicesByNote.delete(note.id);
		}
		saveCollapsedStorage();
	}

	function toggleHeadingCollapse(blockId: string) {
		const next = new Set(collapsedHeadingIds);
		if (next.has(blockId)) {
			next.delete(blockId);
		} else {
			next.add(blockId);
		}
		collapsedHeadingIds = next;
		persistCollapsedForCurrentNote(next);

		// If the currently focused block is now hidden inside the collapsed section, blur it
		if (activeBlockId) {
			queueMicrotask(() => {
				const activeMeta = blockDisplayMeta.find((m) => m.block.id === activeBlockId);
				if (activeMeta?.hidden) {
					activeBlockId = null;
				}
			});
		}
	}

	function expandHeading(blockId: string) {
		if (!collapsedHeadingIds.has(blockId)) return;
		const next = new Set(collapsedHeadingIds);
		next.delete(blockId);
		collapsedHeadingIds = next;
		persistCollapsedForCurrentNote(next);
	}

	// Keep local live blocks synchronized when switching notes or receiving external content updates
	$effect(() => {
		const currentNote = note;
		const noteId = currentNote?.id ?? null;
		const noteContent = currentNote?.content ?? '';
		const noteDeleted = Boolean(currentNote?.deletedAt);

		untrack(() => {
			if (!currentNote) {
				blocks = [];
				activeBlockId = null;
				collapsedHeadingIds = new Set();
				syncedNoteId = null;
				lastEmittedContent = '';
				return;
			}

			const noteChanged = noteId !== syncedNoteId;
			if (noteChanged || noteContent !== lastEmittedContent) {
				const parsed = parseMarkdownBlocks(noteContent);
				const nextBlocks = parsed.map((b) => ({ id: makeBlockId(), raw: b.raw, kind: b.kind }));
				blocks = nextBlocks;
				lastEmittedContent = noteContent;
				syncedNoteId = noteId;

				if (noteChanged) {
					loadCollapsedStorage();
					restoreCollapsedForNote(noteId, nextBlocks);

					// Auto-focus first block only for brand-new empty notes in edit mode
					if (mode === 'edit' && !noteDeleted && !noteContent.trim()) {
						activeBlockId = nextBlocks[0]?.id ?? null;
					} else {
						activeBlockId = null;
					}
				}
			}
		});
	});

	// Exit active block editor when entering View mode, and close mobile actions menu on mode change
	$effect(() => {
		if (mode === 'view') {
			activeBlockId = null;
		} else {
			mobileActionsOpen = false;
		}
	});

	function autoResize(el: HTMLTextAreaElement) {
		el.style.height = '0px';
		el.style.height = `${Math.max(28, el.scrollHeight)}px`;
	}

	function resizeAction(el: HTMLTextAreaElement) {
		autoResize(el);
		return {
			update() {
				autoResize(el);
			}
		};
	}

	function commitBlocks(nextBlocks: LiveBlock[]) {
		blocks = nextBlocks;
		if (collapsedHeadingIds.size > 0) {
			persistCollapsedForCurrentNote(collapsedHeadingIds, nextBlocks);
		}
		const serialized = serializeMarkdownBlocks(nextBlocks);
		lastEmittedContent = serialized;
		onContentChange(serialized);
	}

	function focusBlock(blockId: string, cursor: 'start' | 'end' | number = 'end') {
		if (isViewMode || isTrashed) return;
		activeBlockId = blockId;
		queueMicrotask(() => {
			const el = activeTextarea;
			if (!el) return;
			el.focus();
			autoResize(el);
			const len = el.value.length;
			const pos = cursor === 'start' ? 0 : cursor === 'end' ? len : Math.max(0, Math.min(len, cursor));
			el.setSelectionRange(pos, pos);
		});
	}

	function updateBlockRaw(blockId: string, raw: string) {
		const nextBlocks = blocks.map((b) =>
			b.id === blockId ? { ...b, raw, kind: classifyMarkdownBlock(raw) } : b
		);
		commitBlocks(nextBlocks);
		queueMicrotask(() => {
			if (activeTextarea) autoResize(activeTextarea);
		});
	}

	function toggleTaskInBlock(blockId: string) {
		if (!note || isTrashed) return;
		const nextBlocks = blocks.map((b) => {
			if (b.id !== blockId) return b;
			const toggled = toggleTaskLine(b.raw, 0);
			return { ...b, raw: toggled, kind: classifyMarkdownBlock(toggled) };
		});
		commitBlocks(nextBlocks);
	}

	function handleBlockPreviewClick(e: MouseEvent, block: LiveBlock) {
		if (isViewMode || isTrashed) return;
		const target = e.target;

		// Clicking a checkbox toggles it live without revealing raw markdown
		if (target instanceof HTMLInputElement && target.type === 'checkbox') {
			e.stopPropagation();
			toggleTaskInBlock(block.id);
			return;
		}

		// Ctrl/Cmd+Click on a link opens the link rather than editing
		if (target instanceof HTMLAnchorElement && (e.metaKey || e.ctrlKey)) {
			return;
		}
		if (target instanceof HTMLAnchorElement) {
			e.preventDefault();
		}

		focusBlock(block.id, 'end');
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

	async function enterEditAtBlock(e: MouseEvent, blockId: string) {
		if (isTrashed) return;
		const target = e.target;
		if (target instanceof HTMLInputElement && target.type === 'checkbox') {
			e.stopPropagation();
			toggleTaskInBlock(blockId);
			return;
		}
		if (target instanceof Element && target.closest('a, button, input')) {
			return;
		}
		if (hasTextSelection()) return;
		e.stopPropagation();
		onModeChange('edit');
		await tick();
		focusBlock(blockId, 'end');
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
		handleCanvasBottomClick();
	}

	function handleCanvasBottomClick() {
		if (isViewMode || isTrashed || !note) return;
		// If the bottom of the note is hidden under a collapsed heading, expand it first
		const lastMeta = blockDisplayMeta[blockDisplayMeta.length - 1];
		if (lastMeta?.hidden) {
			for (let i = blockDisplayMeta.length - 1; i >= 0; i--) {
				if (blockDisplayMeta[i].isCollapsed) {
					expandHeading(blockDisplayMeta[i].block.id);
					break;
				}
			}
		}

		const last = blocks[blocks.length - 1];
		if (!last) {
			const created: LiveBlock = { id: makeBlockId(), raw: '', kind: 'paragraph' };
			commitBlocks([created]);
			focusBlock(created.id, 'start');
			return;
		}
		if (!last.raw.trim()) {
			focusBlock(last.id, 'end');
			return;
		}
		const created: LiveBlock = { id: makeBlockId(), raw: '', kind: 'paragraph' };
		commitBlocks([...blocks, created]);
		focusBlock(created.id, 'start');
	}

	function handleBlockPaste(e: ClipboardEvent, index: number) {
		const block = blocks[index];
		if (!block || block.kind === 'code') return;

		const pasted = e.clipboardData?.getData('text/plain');
		if (!pasted || !pasted.includes('\n')) return;

		const el = activeTextarea;
		if (!el) return;

		e.preventDefault();
		const start = el.selectionStart ?? block.raw.length;
		const end = el.selectionEnd ?? block.raw.length;
		const merged = `${block.raw.slice(0, start)}${pasted}${block.raw.slice(end)}`;
		const split = parseMarkdownBlocks(merged).map((b) => ({
			id: makeBlockId(),
			raw: b.raw,
			kind: b.kind
		}));
		const nextBlocks = [...blocks.slice(0, index), ...split, ...blocks.slice(index + 1)];
		commitBlocks(nextBlocks);
		const lastInserted = split[split.length - 1];
		if (lastInserted) {
			focusBlock(lastInserted.id, 'end');
		}
	}

	function handleBlockKeydown(e: KeyboardEvent, index: number) {
		const block = blocks[index];
		const el = activeTextarea;
		if (!block || !el) return;

		const mod = e.metaKey || e.ctrlKey;

		// Inline formatting shortcuts
		if (mod && e.key.toLowerCase() === 'b') {
			e.preventDefault();
			runFormat('bold');
			return;
		}
		if (mod && e.key.toLowerCase() === 'i') {
			e.preventDefault();
			runFormat('italic');
			return;
		}

		// Escape or Cmd/Ctrl+Enter exits current block into live preview
		if (e.key === 'Escape' || (mod && e.key === 'Enter')) {
			e.preventDefault();
			activeBlockId = null;
			return;
		}

		// Tab inserts 2 spaces
		if (e.key === 'Tab') {
			e.preventDefault();
			const start = el.selectionStart;
			const end = el.selectionEnd;
			const next = `${block.raw.slice(0, start)}  ${block.raw.slice(end)}`;
			updateBlockRaw(block.id, next);
			queueMicrotask(() => el.setSelectionRange(start + 2, start + 2));
			return;
		}

		// ArrowUp at top line -> previous visible block
		if (e.key === 'ArrowUp' && !e.shiftKey && !mod && index > 0) {
			const beforeCursor = block.raw.slice(0, el.selectionStart);
			if (!beforeCursor.includes('\n')) {
				for (let prevIdx = index - 1; prevIdx >= 0; prevIdx--) {
					if (!blockDisplayMeta[prevIdx]?.hidden) {
						e.preventDefault();
						focusBlock(blocks[prevIdx].id, 'end');
						return;
					}
				}
			}
		}

		// ArrowDown at bottom line -> next visible block
		if (e.key === 'ArrowDown' && !e.shiftKey && !mod && index < blocks.length - 1) {
			const afterCursor = block.raw.slice(el.selectionEnd);
			if (!afterCursor.includes('\n')) {
				for (let nextIdx = index + 1; nextIdx < blocks.length; nextIdx++) {
					if (!blockDisplayMeta[nextIdx]?.hidden) {
						e.preventDefault();
						focusBlock(blocks[nextIdx].id, 'start');
						return;
					}
				}
			}
		}

		// Backspace at position 0 -> merge into previous block
		if (e.key === 'Backspace' && el.selectionStart === 0 && el.selectionEnd === 0 && index > 0) {
			e.preventDefault();
			const prev = blocks[index - 1];
			// If previous is an empty block, just remove it
			if (!prev.raw.trim()) {
				const nextBlocks = [...blocks.slice(0, index - 1), ...blocks.slice(index)];
				commitBlocks(nextBlocks);
				focusBlock(block.id, 0);
				return;
			}
			// If current block is empty, just remove current and focus previous
			if (!block.raw) {
				const nextBlocks = [...blocks.slice(0, index), ...blocks.slice(index + 1)];
				commitBlocks(nextBlocks);
				focusBlock(prev.id, 'end');
				return;
			}
			// Don't merge text into code blocks or hr; focus previous instead
			if (prev.kind === 'code' || prev.kind === 'table' || prev.kind === 'hr') {
				focusBlock(prev.id, 'end');
				return;
			}
			const joinPos = prev.raw.length;
			const mergedRaw = `${prev.raw}${block.raw}`;
			const mergedBlock: LiveBlock = {
				id: prev.id,
				raw: mergedRaw,
				kind: classifyMarkdownBlock(mergedRaw)
			};
			const nextBlocks = [...blocks.slice(0, index - 1), mergedBlock, ...blocks.slice(index + 1)];
			commitBlocks(nextBlocks);
			focusBlock(prev.id, joinPos);
			return;
		}

		// Enter behavior
		if (e.key === 'Enter' && !e.shiftKey && !mod) {
			// Inside fenced code blocks or tables, keep newlines inside the block
			if (block.kind === 'code' || block.kind === 'table') {
				return;
			}

			const start = el.selectionStart;
			const end = el.selectionEnd;
			const before = block.raw.slice(0, start);
			const after = block.raw.slice(end);

			// Auto-expand ```lang into a fenced code block
			if (/^```[\w-]*$/.test(before.trim()) && !after.trim()) {
				e.preventDefault();
				const expanded = `${before.trim()}\n\n\`\`\``;
				updateBlockRaw(block.id, expanded);
				const pos = before.trim().length + 1;
				queueMicrotask(() => el.setSelectionRange(pos, pos));
				return;
			}

			e.preventDefault();

			// Smart list continuation / exit on empty item
			const taskMatch = block.raw.match(/^(\s*[-*+]\s+\[[ xX]\]\s+)(.*)$/);
			const bulletMatch = !taskMatch ? block.raw.match(/^(\s*[-*+]\s+)(.*)$/) : null;
			const orderedMatch = block.raw.match(/^(\s*)(\d+)(\.\s+)(.*)$/);

			if (taskMatch && !taskMatch[2].trim()) {
				updateBlockRaw(block.id, '');
				return;
			}
			if (bulletMatch && !bulletMatch[2].trim()) {
				updateBlockRaw(block.id, '');
				return;
			}
			if (orderedMatch && !orderedMatch[4].trim()) {
				updateBlockRaw(block.id, '');
				return;
			}

			let nextPrefix = '';
			if (taskMatch) {
				nextPrefix = taskMatch[1].replace(/\[[xX]\]/, '[ ]');
			} else if (bulletMatch) {
				nextPrefix = bulletMatch[1];
			} else if (orderedMatch) {
				nextPrefix = `${orderedMatch[1]}${Number(orderedMatch[2]) + 1}${orderedMatch[3]}`;
			}

			const currentRaw = before;
			const newRaw = `${nextPrefix}${after}`;

			const updatedCurr: LiveBlock = {
				id: block.id,
				raw: currentRaw,
				kind: classifyMarkdownBlock(currentRaw)
			};
			const inserted: LiveBlock = {
				id: makeBlockId(),
				raw: newRaw,
				kind: classifyMarkdownBlock(newRaw)
			};

			// If pressing Enter on a collapsed heading, expand it so the new block is visible
			if (collapsedHeadingIds.has(block.id)) {
				expandHeading(block.id);
			}

			const nextBlocks = [
				...blocks.slice(0, index),
				updatedCurr,
				inserted,
				...blocks.slice(index + 1)
			];
			commitBlocks(nextBlocks);
			focusBlock(inserted.id, nextPrefix.length);
		}
	}

	function runFormat(action: FormatAction) {
		if (!note || isTrashed) return;
		if (isViewMode) {
			onModeChange('edit');
		}

		// If no active block, create or focus the last block
		if (!activeBlockId) {
			const last = blocks[blocks.length - 1];
			if (last && !last.raw.trim()) {
				activeBlockId = last.id;
			} else {
				const created: LiveBlock = { id: makeBlockId(), raw: '', kind: 'paragraph' };
				commitBlocks([...blocks, created]);
				activeBlockId = created.id;
			}
			queueMicrotask(() => runFormat(action));
			return;
		}

		const idx = blocks.findIndex((b) => b.id === activeBlockId);
		if (idx === -1) return;
		const block = blocks[idx];
		const el = activeTextarea;
		const start = el?.selectionStart ?? block.raw.length;
		const end = el?.selectionEnd ?? block.raw.length;

		if (action === 'table') {
			const tableRaw = `| Column 1 | Column 2 |\n| --- | --- |\n| Value 1 | Value 2 |`;
			if (!block.raw.trim()) {
				updateBlockRaw(block.id, tableRaw);
				focusBlock(block.id, 2);
			} else {
				const created: LiveBlock = { id: makeBlockId(), raw: tableRaw, kind: 'table' };
				const nextBlocks = [...blocks.slice(0, idx + 1), created, ...blocks.slice(idx + 1)];
				commitBlocks(nextBlocks);
				focusBlock(created.id, 2);
			}
			return;
		}

		if (action === 'hr') {
			const hrBlock: LiveBlock = { id: makeBlockId(), raw: '---', kind: 'hr' };
			const afterBlock: LiveBlock = { id: makeBlockId(), raw: '', kind: 'paragraph' };
			const nextBlocks = !block.raw.trim()
				? [...blocks.slice(0, idx), hrBlock, afterBlock, ...blocks.slice(idx + 1)]
				: [...blocks.slice(0, idx + 1), hrBlock, afterBlock, ...blocks.slice(idx + 1)];
			commitBlocks(nextBlocks);
			focusBlock(afterBlock.id, 0);
			return;
		}

		const next = applyFormatToValue(block.raw, start, end, action);
		updateBlockRaw(block.id, next.value.trimEnd());
		queueMicrotask(() => {
			if (!activeTextarea) return;
			activeTextarea.focus();
			autoResize(activeTextarea);
			activeTextarea.setSelectionRange(next.selectionStart, next.selectionEnd);
		});
	}

	function getBlockSpacingClass(index: number): string {
		if (index === 0) return '';
		const prev = blocks[index - 1];
		const curr = blocks[index];
		const compactPair =
			(curr.kind === 'task' && prev.kind === 'task') ||
			(curr.kind === 'bullet' && prev.kind === 'bullet') ||
			(curr.kind === 'ordered' && prev.kind === 'ordered');
		if (compactPair) return 'mt-0.5';
		if (curr.kind === 'heading') return 'mt-4';
		return 'mt-2.5';
	}

	function getEditorTextClass(block: LiveBlock): string {
		if (block.kind === 'code' || block.kind === 'table') {
			return 'font-mono text-[13.5px] leading-relaxed rounded-xl border border-[var(--notes-border)] bg-[var(--notes-surface)] px-3.5 py-2.5';
		}
		if (block.kind === 'quote') {
			return 'border-l-[3px] border-[var(--notes-accent)] pl-3.5 italic text-[var(--notes-text-secondary)] text-[0.965rem] leading-[1.7]';
		}
		if (block.kind === 'heading') {
			const level = block.raw.match(/^(#{1,6})\s/)?.[1].length ?? 2;
			if (level === 1) return 'text-[1.65rem] font-bold tracking-tight leading-[1.25]';
			if (level === 2) return 'text-[1.32rem] font-bold tracking-tight leading-[1.3]';
			return 'text-[1.1rem] font-semibold tracking-tight leading-[1.35]';
		}
		return 'text-[0.965rem] leading-[1.7]';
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

	const flatFormatButtons = formatGroups.flat();
</script>

{#snippet formatIcon(action: FormatAction)}
	{#if action === 'heading'}
		<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
			<path d="M5 5v14" />
			<path d="M15 5v14" />
			<path d="M5 12h10" />
			<path d="M19 14c0-1.1.9-2 2-2s2 .9 2 2c0 .8-.5 1.4-1.2 1.9L19 19h4" />
		</svg>
	{:else if action === 'bold'}
		<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
			<path d="M6 4h8a4 4 0 0 1 0 8H6z" />
			<path d="M6 12h9a4 4 0 0 1 0 8H6z" />
		</svg>
	{:else if action === 'italic'}
		<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
			<line x1="19" x2="10" y1="4" y2="4" />
			<line x1="14" x2="5" y1="20" y2="20" />
			<line x1="15" x2="9" y1="4" y2="20" />
		</svg>
	{:else if action === 'strike'}
		<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
			<path d="M16 4H9.5a3.5 3.5 0 0 0-3.2 4.9" />
			<path d="M14 12a4 4 0 0 1 0 8H6" />
			<line x1="4" x2="20" y1="12" y2="12" />
		</svg>
	{:else if action === 'checklist'}
		<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
			<path d="m3 7 2 2 4-4" />
			<path d="m3 17 2 2 4-4" />
			<path d="M13 7h8" />
			<path d="M13 17h8" />
		</svg>
	{:else if action === 'bullet'}
		<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
			<circle cx="4.5" cy="6.5" r="1.3" fill="currentColor" stroke="none" />
			<circle cx="4.5" cy="12" r="1.3" fill="currentColor" stroke="none" />
			<circle cx="4.5" cy="17.5" r="1.3" fill="currentColor" stroke="none" />
			<path d="M9 6.5h11" />
			<path d="M9 12h11" />
			<path d="M9 17.5h11" />
		</svg>
	{:else if action === 'number'}
		<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
			<path d="M10 6h11" />
			<path d="M10 12h11" />
			<path d="M10 18h11" />
			<path d="M4 6h1v4" />
			<path d="M4 10h2" />
			<path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1" />
		</svg>
	{:else if action === 'quote'}
		<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
			<path d="M10 11H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v6c0 2.667-1.333 4.333-4 5" />
			<path d="M19 11h-4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v6c0 2.667-1.333 4.333-4 5" />
		</svg>
	{:else if action === 'code'}
		<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
			<polyline points="16 18 22 12 16 6" />
			<polyline points="8 6 2 12 8 18" />
		</svg>
	{:else if action === 'codeblock'}
		<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
			<rect width="18" height="16" x="3" y="4" rx="2.5" />
			<path d="m7.5 9.5 3 2.5-3 2.5" />
			<path d="M13 14.5h3.5" />
		</svg>
	{:else if action === 'link'}
		<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
			<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
			<path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
		</svg>
	{:else if action === 'table'}
		<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
			<rect width="18" height="16" x="3" y="4" rx="2" />
			<path d="M3 10h18" />
			<path d="M3 15h18" />
			<path d="M9 4v16" />
			<path d="M15 4v16" />
		</svg>
	{:else if action === 'hr'}
		<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
			<path d="M6 6h12" opacity="0.4" />
			<path d="M3 12h18" stroke-width="2.4" />
			<path d="M6 18h12" opacity="0.4" />
		</svg>
	{/if}
{/snippet}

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
	<!-- Desktop Top macOS Toolbar -->
	<header
		class="hidden h-13 shrink-0 items-center justify-between gap-2 border-b border-[var(--notes-border)] bg-[var(--notes-toolbar)] px-3 backdrop-blur-md md:flex"
	>
		<!-- Left toolbar controls -->
		<div class="flex items-center gap-1">
			<button
				type="button"
				onclick={onToggleSidebar}
				title={sidebarOpen ? 'Hide sidebar (⌘\\)' : 'Show sidebar (⌘\\)'}
				aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
				class="inline-flex rounded-lg p-1.5 text-[var(--notes-text-secondary)] transition hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)]"
			>
				<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
					<rect width="18" height="18" x="3" y="3" rx="2" />
					<path d="M9 3v18" />
				</svg>
			</button>

			{#if note && !isTrashed}
				<div
					class="flex max-w-[200px] items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-[var(--notes-text-secondary)] select-none"
					title={`Folder: ${currentFolderName}`}
				>
					<svg
						class="h-3.5 w-3.5 shrink-0 text-[var(--notes-accent)]"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="1.9"
					>
						<path
							d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"
						/>
					</svg>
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
					class="rounded-lg p-1.5 text-[var(--notes-text-secondary)] transition hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)]"
				>
					<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
						<path d="M2 9V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-1" />
						<path d="M2 13h10" />
						<path d="m9 16 3-3-3-3" />
					</svg>
				</button>

				<button
					type="button"
					onclick={onTogglePin}
					title={note.isPinned ? 'Unpin note' : 'Pin note'}
					aria-label={note.isPinned ? 'Unpin note' : 'Pin note'}
					class="rounded-lg p-1.5 transition hover:bg-[var(--notes-hover)] {note.isPinned
						? 'text-[var(--notes-accent)]'
						: 'text-[var(--notes-text-secondary)] hover:text-[var(--notes-text)]'}"
				>
					<svg
						class="h-4 w-4"
						viewBox="0 0 24 24"
						fill={note.isPinned ? 'currentColor' : 'none'}
						stroke="currentColor"
						stroke-width="1.8"
					>
						<path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
					</svg>
				</button>

				<button
					type="button"
					onclick={shareOrExportNote}
					title="Share / Export Markdown (.md)"
					aria-label="Share or export note"
					class="rounded-lg p-1.5 text-[var(--notes-text-secondary)] transition hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)]"
				>
					<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
						<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
						<polyline points="16 6 12 2 8 6" />
						<line x1="12" x2="12" y1="2" y2="15" />
					</svg>
				</button>

				<button
					type="button"
					onclick={onDelete}
					title="Move to Recently Deleted"
					aria-label="Delete note"
					class="rounded-lg p-1.5 text-[var(--notes-text-secondary)] transition hover:bg-red-500/10 hover:text-[var(--notes-danger)]"
				>
					<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
						<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14Z" />
					</svg>
				</button>
			{/if}

			<!-- Apple Notes Checkmark (Done -> View Mode) / Edit Toggle -->
			{#if note && !isTrashed}
				<div class="mx-1 h-4 w-px bg-[var(--notes-border)]" aria-hidden="true"></div>
				{#if isViewMode}
					<button
						type="button"
						onclick={() => onModeChange('edit')}
						title="Edit note"
						aria-label="Edit note"
						class="inline-flex h-7 items-center gap-1.5 rounded-full border border-[var(--notes-border)] bg-[var(--notes-surface)] px-2.5 text-xs font-medium text-[var(--notes-text)] transition hover:border-[var(--notes-accent)] hover:text-[var(--notes-accent)]"
					>
						<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
							<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
						</svg>
						<span>Edit</span>
					</button>
				{:else}
					<button
						type="button"
						onclick={() => {
							activeBlockId = null;
							onModeChange('view');
						}}
						title="Done — Open view mode"
						aria-label="Done editing (open view mode)"
						class="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--notes-accent)] text-white shadow-xs transition hover:bg-[var(--notes-accent-hover)] dark:text-[#1c1c1e]"
					>
						<svg
							class="h-4 w-4"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2.6"
							stroke-linecap="round"
							stroke-linejoin="round"
						>
							<path d="M20 6 9 17l-5-5" />
						</svg>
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
				<svg class="h-7 w-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
					<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
					<polyline points="14 2 14 8 20 8" />
					<line x1="8" x2="16" y1="13" y2="13" />
					<line x1="8" x2="13" y1="17" y2="17" />
				</svg>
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

		<div class="flex-1 overflow-y-auto px-6 py-7 md:px-12">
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
		<!-- Unified Single-Pane Canvas (Live Preview Edit Mode OR Clean View Mode) -->
		<div class="flex-1 overflow-y-auto px-9 py-6 md:px-14">
			<div class="mx-auto flex min-h-full max-w-3xl flex-col">
				<!-- Centered Apple Notes Metadata -->
				<div
					class="mb-4 flex flex-wrap items-center justify-center gap-2 text-[11.5px] text-[var(--notes-text-muted)]"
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
						class="mb-5 cursor-text text-2xl font-bold tracking-tight text-[var(--notes-text)] md:text-[1.75rem]"
					>
						{note.title.trim() || 'Untitled Note'}
					</h1>
				{:else}
					<input
						bind:this={titleInputEl}
						type="text"
						value={note.title}
						oninput={(e) => onTitleChange(e.currentTarget.value)}
						onfocus={() => (activeBlockId = null)}
						onkeydown={(e) => {
							if (e.key === 'Enter' || e.key === 'ArrowDown') {
								e.preventDefault();
								if (blocks[0]) {
									focusBlock(blocks[0].id, 'start');
								} else {
									handleCanvasBottomClick();
								}
							}
						}}
						placeholder="Title"
						aria-label="Note title"
						class="mb-4 w-full bg-transparent text-2xl font-bold tracking-tight text-[var(--notes-text)] placeholder-[var(--notes-text-muted)] outline-none md:text-[1.75rem]"
					/>
				{/if}

				{#if isViewMode}
					<!-- Clean Read/View Mode: clicking any block or blank space below switches into Edit mode -->
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<div
						onclick={enterEditAtBottom}
						class="flex flex-1 cursor-text flex-col pb-28"
						aria-label="Note view mode"
					>
						{#if !note.content.trim()}
							<div class="notes-markdown">
								{@html fullRenderedHtml}
							</div>
						{:else}
							{#each blockDisplayMeta as item (item.block.id)}
								{#if !item.hidden}
									<div class="{getBlockSpacingClass(item.index)}">
										{#if item.headingLevel !== null}
											<div class="group/heading relative">
												{#if item.hasCollapsibleContent}
													<button
														type="button"
														onclick={(e) => {
															e.stopPropagation();
															toggleHeadingCollapse(item.block.id);
														}}
														aria-expanded={!item.isCollapsed}
														aria-label={item.isCollapsed ? 'Expand section' : 'Collapse section'}
														class="absolute top-1/2 -left-7 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md transition hover:bg-[var(--notes-hover)] {item.isCollapsed
															? 'text-[var(--notes-accent)] opacity-100'
															: 'text-[var(--notes-text-muted)] opacity-55 hover:text-[var(--notes-text)] hover:opacity-100 group-hover/heading:opacity-100'}"
													>
														<svg
															class="h-3.5 w-3.5 transition-transform duration-150 {item.isCollapsed
																? ''
																: 'rotate-90'}"
															viewBox="0 0 24 24"
															fill="none"
															stroke="currentColor"
															stroke-width="2.5"
															stroke-linecap="round"
															stroke-linejoin="round"
														>
															<path d="m9 18 6-6-6-6" />
														</svg>
													</button>
												{/if}
												<!-- svelte-ignore a11y_click_events_have_key_events -->
												<!-- svelte-ignore a11y_no_static_element_interactions -->
												<div
													onclick={(e) => enterEditAtBlock(e, item.block.id)}
													class="notes-markdown live-block-preview"
												>
													{@html renderSingleBlock(item.block.raw)}
												</div>
											</div>
										{:else}
											<!-- svelte-ignore a11y_click_events_have_key_events -->
											<!-- svelte-ignore a11y_no_static_element_interactions -->
											<div
												onclick={(e) => enterEditAtBlock(e, item.block.id)}
												class="notes-markdown live-block-preview"
											>
												{@html renderSingleBlock(item.block.raw)}
											</div>
										{/if}
									</div>
								{/if}
							{/each}
						{/if}

						<!-- Blank space below the note in View mode (clicking enters Edit mode at the end) -->
						<div class="min-h-36 flex-1" aria-hidden="true"></div>
					</div>
				{:else}
					<!-- Unified Live-Preview Block Editor -->
					<div class="flex flex-1 flex-col" aria-label="Live preview Markdown editor">
						{#each blockDisplayMeta as item (item.block.id)}
							{#if !item.hidden}
								{@const block = item.block}
								{@const index = item.index}
								{@const isActive = activeBlockId === block.id}
								<div class="{getBlockSpacingClass(index)}">
									{#if item.headingLevel !== null}
										<div class="group/heading relative">
											{#if item.hasCollapsibleContent}
												<button
													type="button"
													onmousedown={(e) => e.preventDefault()}
													onclick={(e) => {
														e.stopPropagation();
														toggleHeadingCollapse(block.id);
													}}
													aria-expanded={!item.isCollapsed}
													aria-label={item.isCollapsed ? 'Expand section' : 'Collapse section'}
													class="absolute top-1/2 -left-7 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md transition hover:bg-[var(--notes-hover)] {item.isCollapsed
														? 'text-[var(--notes-accent)] opacity-100'
														: 'text-[var(--notes-text-muted)] opacity-50 hover:text-[var(--notes-text)] hover:opacity-100 group-hover/heading:opacity-100'}"
												>
													<svg
														class="h-3.5 w-3.5 transition-transform duration-150 {item.isCollapsed
															? ''
															: 'rotate-90'}"
														viewBox="0 0 24 24"
														fill="none"
														stroke="currentColor"
														stroke-width="2.5"
														stroke-linecap="round"
														stroke-linejoin="round"
													>
														<path d="m9 18 6-6-6-6" />
													</svg>
												</button>
											{/if}

											{#if isActive}
												<textarea
													bind:this={activeTextarea}
													use:resizeAction
													rows={1}
													value={block.raw}
													oninput={(e) => updateBlockRaw(block.id, e.currentTarget.value)}
													onkeydown={(e) => handleBlockKeydown(e, index)}
													onpaste={(e) => handleBlockPaste(e, index)}
													onblur={() => {
														if (activeBlockId === block.id) {
															activeBlockId = null;
														}
													}}
													placeholder="Heading"
													aria-label="Active Markdown block"
													spellcheck="true"
													class="block w-full resize-none overflow-hidden bg-transparent text-[var(--notes-text)] placeholder-[var(--notes-text-muted)] outline-none {getEditorTextClass(
														block
													)}"
												></textarea>
											{:else}
												<!-- svelte-ignore a11y_click_events_have_key_events -->
												<!-- svelte-ignore a11y_no_static_element_interactions -->
												<div
													onclick={(e) => handleBlockPreviewClick(e, block)}
													class="notes-markdown live-block-preview cursor-text rounded-md transition-colors hover:bg-[var(--notes-hover)]/45"
												>
													{@html renderSingleBlock(block.raw)}
												</div>
											{/if}
										</div>
									{:else if isActive}
										<textarea
											bind:this={activeTextarea}
											use:resizeAction
											rows={1}
											value={block.raw}
											oninput={(e) => updateBlockRaw(block.id, e.currentTarget.value)}
											onkeydown={(e) => handleBlockKeydown(e, index)}
											onpaste={(e) => handleBlockPaste(e, index)}
											onblur={() => {
												if (activeBlockId === block.id) {
													activeBlockId = null;
												}
											}}
											placeholder={blocks.length === 1
												? 'Start writing in Markdown…'
												: 'Type Markdown…'}
											aria-label="Active Markdown block"
											spellcheck="true"
											class="block w-full resize-none overflow-hidden bg-transparent text-[var(--notes-text)] placeholder-[var(--notes-text-muted)] outline-none {getEditorTextClass(
												block
											)}"
										></textarea>
									{:else}
										<!-- svelte-ignore a11y_click_events_have_key_events -->
										<!-- svelte-ignore a11y_no_static_element_interactions -->
										<div
											onclick={(e) => handleBlockPreviewClick(e, block)}
											class="notes-markdown live-block-preview cursor-text rounded-md transition-colors hover:bg-[var(--notes-hover)]/45 {block.raw.trim()
												? ''
												: 'text-[var(--notes-text-muted)]'}"
										>
											{#if block.raw.trim()}
												{@html renderSingleBlock(block.raw)}
											{:else if blocks.length === 1}
												<p class="italic text-[var(--notes-text-muted)]">
													Start writing in Markdown…
												</p>
											{:else}
												<div class="h-6"></div>
											{/if}
										</div>
									{/if}
								</div>
							{/if}
						{/each}

						<!-- Clickable empty canvas area below blocks -->
						<!-- svelte-ignore a11y_click_events_have_key_events -->
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div
							onclick={handleCanvasBottomClick}
							class="min-h-36 flex-1 cursor-text pb-28"
							aria-hidden="true"
						></div>
					</div>
				{/if}
			</div>
		</div>

		<!-- Desktop Floating Bottom Markdown Actions Dock (only in Edit mode) -->
		{#if !isViewMode}
			<div
				class="pointer-events-none absolute inset-x-0 bottom-5 z-20 hidden justify-center px-4 md:flex"
			>
				<div
					class="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-2xl border border-[var(--notes-border)] bg-[var(--notes-toolbar)] px-2.5 py-2 shadow-xl shadow-black/10 backdrop-blur-xl dark:shadow-black/50"
					role="toolbar"
					aria-label="Markdown formatting"
				>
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
									runFormat(btn.action);
								}}
								title={btn.shortcut ? `${btn.title} (${btn.shortcut})` : btn.title}
								aria-label={btn.shortcut ? `${btn.title} (${btn.shortcut})` : btn.title}
								class="group relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[var(--notes-text-secondary)] transition hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)] active:scale-95"
							>
								<!-- Floating Hover Tooltip -->
								<span
									class="pointer-events-none absolute bottom-full left-1/2 z-30 mb-2.5 hidden -translate-x-1/2 items-center gap-1.5 rounded-lg border border-[var(--notes-border)] bg-[var(--notes-editor)] px-2.5 py-1 text-[11.5px] font-medium whitespace-nowrap text-[var(--notes-text)] shadow-md group-hover:flex group-focus-visible:flex"
								>
									<span>{btn.title}</span>
									{#if btn.shortcut}
										<kbd class="text-[10.5px] text-[var(--notes-text-muted)]">{btn.shortcut}</kbd>
									{/if}
								</span>

								{@render formatIcon(btn.action)}
							</button>
						{/each}
					{/each}
				</div>
			</div>
		{/if}
	{/if}

	<!-- Mobile 3-Section Floating Bottom Bar -->
	<div
		class="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex items-center gap-2 px-3 pb-[env(safe-area-inset-bottom)] md:hidden"
		aria-label="Mobile navigation and note controls"
	>
		<!-- Section 1: Menu Button (opens bottom drawer) -->
		<button
			type="button"
			onclick={onOpenMobileSidebar}
			aria-label="Open folders and notes menu"
			class="pointer-events-auto flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--notes-border)] bg-[var(--notes-toolbar)] text-[var(--notes-text)] shadow-lg shadow-black/10 backdrop-blur-xl transition active:scale-95 dark:shadow-black/50"
		>
			<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
				<path d="M4 7h16" />
				<path d="M4 12h16" />
				<path d="M4 17h16" />
			</svg>
		</button>

		<!-- Section 2: Center Floating Pill (Scrollable Markdown Actions in Edit Mode / Folder Name + Options Menu in View Mode) -->
		<div bind:this={mobileActionsEl} class="pointer-events-auto relative min-w-0 flex-1">
			{#if mobileActionsOpen && note && !isTrashed && isViewMode}
				<div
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
						class="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-[var(--notes-text)] transition active:bg-[var(--notes-hover)]"
					>
						<svg class="h-[18px] w-[18px] text-[var(--notes-text-secondary)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
							<path d="M2 9V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-1" />
							<path d="M2 13h10" />
							<path d="m9 16 3-3-3-3" />
						</svg>
						<span>Move to Folder</span>
					</button>

					<button
						type="button"
						role="menuitem"
						onclick={() => {
							mobileActionsOpen = false;
							onTogglePin();
						}}
						class="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-[var(--notes-text)] transition active:bg-[var(--notes-hover)]"
					>
						<svg
							class="h-[18px] w-[18px] {note.isPinned
								? 'text-[var(--notes-accent)]'
								: 'text-[var(--notes-text-secondary)]'}"
							viewBox="0 0 24 24"
							fill={note.isPinned ? 'currentColor' : 'none'}
							stroke="currentColor"
							stroke-width="1.9"
						>
							<path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
						</svg>
						<span>{note.isPinned ? 'Unpin Note' : 'Pin Note'}</span>
					</button>

					<button
						type="button"
						role="menuitem"
						onclick={() => {
							mobileActionsOpen = false;
							void shareOrExportNote();
						}}
						class="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-[var(--notes-text)] transition active:bg-[var(--notes-hover)]"
					>
						<svg class="h-[18px] w-[18px] text-[var(--notes-text-secondary)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
							<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
							<polyline points="16 6 12 2 8 6" />
							<line x1="12" x2="12" y1="2" y2="15" />
						</svg>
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
						class="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-[var(--notes-danger)] transition active:bg-red-500/10"
					>
						<svg class="h-[18px] w-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9">
							<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14Z" />
						</svg>
						<span>Delete Note</span>
					</button>
				</div>
			{/if}

			<div
				class="flex h-12 w-full items-center overflow-hidden rounded-full border border-[var(--notes-border)] bg-[var(--notes-toolbar)] shadow-lg shadow-black/10 backdrop-blur-xl dark:shadow-black/50"
			>
				{#if !note}
					<button
						type="button"
						onclick={onCreateNote}
						class="flex h-full w-full items-center justify-center gap-2 px-4 text-sm font-semibold text-[var(--notes-accent)]"
					>
						<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
							<path d="M12 5v14M5 12h14" />
						</svg>
						<span>New Note</span>
					</button>
				{:else if isTrashed}
					<div class="flex h-full w-full items-center justify-around gap-1 px-2">
						<button
							type="button"
							onclick={onRestore}
							class="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-[var(--notes-accent)] active:bg-[var(--notes-hover)]"
						>
							<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
								<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
								<path d="M3 3v5h5" />
							</svg>
							<span>Recover</span>
						</button>
						<div class="h-5 w-px bg-[var(--notes-border)]"></div>
						<button
							type="button"
							onclick={onPermanentDelete}
							class="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-[var(--notes-danger)] active:bg-red-500/10"
						>
							<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
								<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14Z" />
							</svg>
							<span>Delete</span>
						</button>
					</div>
				{:else if isViewMode}
					<!-- View Mode Pill: Current Folder Name + Options Menu Button -->
					<div class="flex h-full w-full items-center justify-between gap-2 pr-1.5 pl-4">
						<div class="flex min-w-0 flex-1 items-center gap-2.5 text-[15px] font-medium text-[var(--notes-text)] select-none">
							<svg
								class="h-5 w-5 shrink-0 text-[var(--notes-accent)]"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
							>
								<path
									d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"
								/>
							</svg>
							<span class="truncate">{currentFolderName}</span>
						</div>

						<button
							type="button"
							onclick={() => (mobileActionsOpen = !mobileActionsOpen)}
							aria-expanded={mobileActionsOpen}
							aria-haspopup="menu"
							aria-label="Note options"
							class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition active:scale-95 {mobileActionsOpen
								? 'bg-[var(--notes-hover)] text-[var(--notes-accent)]'
								: 'text-[var(--notes-text-secondary)] hover:bg-[var(--notes-hover)]'}"
						>
							<svg class="h-5 w-5" viewBox="0 0 24 24" fill="currentColor">
								<circle cx="5" cy="12" r="1.8" />
								<circle cx="12" cy="12" r="1.8" />
								<circle cx="19" cy="12" r="1.8" />
							</svg>
						</button>
					</div>
				{:else}
					<!-- Edit Mode: Horizontally Scrollable Markdown Formatting Icons -->
					<div
						class="no-scrollbar flex h-full w-full items-center gap-0.5 overflow-x-auto px-2"
						role="toolbar"
						aria-label="Mobile Markdown formatting"
					>
						{#each flatFormatButtons as btn (btn.action)}
							<button
								type="button"
								onmousedown={(e) => e.preventDefault()}
								onclick={() => runFormat(btn.action)}
								aria-label={btn.title}
								class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--notes-text-secondary)] transition active:scale-90 active:bg-[var(--notes-hover)] active:text-[var(--notes-text)]"
							>
								{@render formatIcon(btn.action)}
							</button>
						{/each}
					</div>
				{/if}
			</div>
		</div>

		<!-- Section 3: Check Icon (exit Edit -> View Mode) OR Edit Icon (enter Edit Mode) -->
		{#if note && !isTrashed}
			{#if isViewMode}
				<button
					type="button"
					onclick={() => onModeChange('edit')}
					aria-label="Edit note"
					class="pointer-events-auto flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--notes-border)] bg-[var(--notes-toolbar)] text-[var(--notes-accent)] shadow-lg shadow-black/10 backdrop-blur-xl transition active:scale-95 dark:shadow-black/50"
				>
					<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
						<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
					</svg>
				</button>
			{:else}
				<button
					type="button"
					onclick={() => {
						activeBlockId = null;
						onModeChange('view');
					}}
					aria-label="Done editing (open view mode)"
					class="pointer-events-auto flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--notes-accent)] text-white shadow-lg shadow-black/15 transition active:scale-95 dark:text-[#1c1c1e]"
				>
					<svg
						class="h-5 w-5"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2.6"
						stroke-linecap="round"
						stroke-linejoin="round"
					>
						<path d="M20 6 9 17l-5-5" />
					</svg>
				</button>
			{/if}
		{:else}
			<button
				type="button"
				onclick={onCreateNote}
				aria-label="Create new note"
				class="pointer-events-auto flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--notes-accent)] text-white shadow-lg shadow-black/15 transition active:scale-95 dark:text-[#1c1c1e]"
			>
				<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
					<path d="M12 20h9" />
					<path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z" />
				</svg>
			</button>
		{/if}
	</div>
	<!-- Move Note to Folder Modal -->
	{#if moveModalOpen && note && !isTrashed}
		<div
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
				class="relative z-10 w-full max-w-sm overflow-hidden rounded-2xl border border-[var(--notes-border)] bg-[var(--notes-editor)] shadow-2xl"
			>
				<div class="flex items-center justify-between border-b border-[var(--notes-border-subtle)] px-4 py-3.5">
					<div class="min-w-0">
						<h3 id="move-note-modal-title" class="text-sm font-semibold text-[var(--notes-text)]">
							Move Note
						</h3>
						<p class="truncate text-xs text-[var(--notes-text-muted)]">
							{note.title.trim() || 'Untitled Note'}
						</p>
					</div>
					<button
						type="button"
						onclick={() => (moveModalOpen = false)}
						aria-label="Close move modal"
						class="rounded-lg p-1.5 text-[var(--notes-text-muted)] transition hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)]"
					>
						<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
							<path d="M18 6 6 18M6 6l12 12" />
						</svg>
					</button>
				</div>

				<div class="max-h-72 overflow-y-auto p-2">
					{#each folderOptions as opt (opt.id)}
						{@const isCurrent = note.folderId === opt.id}
						<button
							type="button"
							onclick={() => selectMoveDestination(opt.id)}
							class="relative flex w-full items-center gap-2.5 rounded-xl py-2.5 pr-3 text-left text-sm transition {isCurrent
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
							<span class="min-w-0 flex-1 truncate">{opt.name}</span>
							{#if isCurrent}
								<svg
									class="h-4 w-4 shrink-0 text-[var(--notes-accent)]"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2.5"
									stroke-linecap="round"
									stroke-linejoin="round"
								>
									<path d="M20 6 9 17l-5-5" />
								</svg>
							{/if}
						</button>
					{/each}
				</div>
			</div>
		</div>
	{/if}
</main>
