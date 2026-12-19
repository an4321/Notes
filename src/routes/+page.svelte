<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { fade, fly } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import type { PageData } from './$types';
	import type { EditorMode, FolderDTO, NoteDTO, ThemePreference } from '#lib/types.ts';
	import {
		addFolderAncestors,
		buildDescendantsByFolder,
		computeFolderNoteCounts,
		createFolderApi,
		createNoteApi,
		deleteFolderApi,
		deleteNoteApi,
		emptyTrashApi,
		moveFolderApi,
		patchNoteApi,
		renameFolderApi,
		restoreNoteApi
	} from '#lib/workspaceApi.ts';
	import Sidebar from '#lib/components/Sidebar.svelte';
	import MarkdownEditor from '#lib/components/MarkdownEditor.svelte';
	import SearchModal from '#lib/components/SearchModal.svelte';
	import ConfirmDialog, { type ConfirmModalConfig } from '#lib/components/ConfirmDialog.svelte';
	import MoveFolderModal from '#lib/components/MoveFolderModal.svelte';
	import MoveNoteModal from '#lib/components/editor/MoveNoteModal.svelte';
	import WorkspaceLoading from '#lib/components/WorkspaceLoading.svelte';

	let { data }: { data: PageData } = $props();

	// Workspace state (initialized synchronously from SSR data so empty state never flashes)
	const initialFirstActive = untrack(() => data.notes.find((n) => !n.deletedAt) ?? null);
	let folders = $state<FolderDTO[]>(untrack(() => data.folders));
	let notes = $state<NoteDTO[]>(untrack(() => data.notes));
	let activeFolderId = $state<string | null>(
		initialFirstActive?.folderId ?? untrack(() => data.folders[0]?.id ?? null)
	);
	let selectedNoteId = $state<string | null>(initialFirstActive?.id ?? null);
	let expandedIds = $state<Set<string>>(new Set(untrack(() => data.folders.map((f) => f.id))));

	let workspaceReady = $state(false);
	let searchOpen = $state(false);
	let editorMode = $state<EditorMode>('edit');
	let sidebarOpen = $state(true);
	let sidebarPeek = $state(false);
	let mobileSidebarOpen = $state(false);
	let peekContainerEl: HTMLDivElement | undefined = $state();
	let peekCloseTimer: ReturnType<typeof setTimeout> | null = null;

	let saveState = $state<'saved' | 'saving' | 'error'>('saved');
	let themePreference = $state<ThemePreference>('system');
	let vimEnabled = $state(false);

	let toast = $state<{ message: string; undo?: () => void } | null>(null);
	let toastTimer: ReturnType<typeof setTimeout> | null = null;

	let confirmModal = $state<ConfirmModalConfig | null>(null);
	let moveFolderOpen = $state(false);
	let moveFolderTarget = $state<FolderDTO | null>(null);
	let moveNoteOpen = $state(false);
	let moveNoteTarget = $state<NoteDTO | null>(null);
	let markdownEditorRef: MarkdownEditor | undefined = $state();
	let searchReturnEl: HTMLElement | null = null;

	let pendingSaveNoteId: string | null = null;
	let saveTimer: ReturnType<typeof setTimeout> | null = null;

	// Hydrate state strictly when SvelteKit `data` changes (never re-run on local state changes)
	let lastHydratedData: PageData | null = untrack(() => data);
	$effect(() => {
		const currentData = data;
		if (currentData === lastHydratedData) return;
		lastHydratedData = currentData;

		untrack(() => {
			folders = currentData.folders;
			notes = currentData.notes;
			expandedIds = new Set(currentData.folders.map((f) => f.id));

			if (!selectedNoteId || !currentData.notes.some((n) => n.id === selectedNoteId)) {
				const firstActive = currentData.notes.find((n) => !n.deletedAt);
				selectedNoteId = firstActive?.id ?? null;
				activeFolderId = firstActive?.folderId ?? currentData.folders[0]?.id ?? null;
			}
		});
	});

	function applyTheme(pref: ThemePreference) {
		themePreference = pref;
		const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
		const dark = pref === 'dark' || (pref === 'system' && prefersDark);
		document.documentElement.classList.toggle('dark', dark);
		document.documentElement.dataset.themePref = pref;
		const themeMeta = document.querySelector('meta[name="theme-color"]');
		if (themeMeta) {
			themeMeta.setAttribute('content', dark ? '#1e1e20' : '#ffffff');
		}
		try {
			localStorage.setItem('magpie-theme', pref);
		} catch {
			// ignore storage errors
		}
	}

	onMount(() => {
		try {
			const savedPref = localStorage.getItem('magpie-theme') as ThemePreference | null;
			applyTheme(
				savedPref === 'light' || savedPref === 'dark' || savedPref === 'system'
					? savedPref
					: 'system'
			);

			const savedMode = localStorage.getItem('magpie-editor-mode') as EditorMode | null;
			editorMode = savedMode === 'edit' || savedMode === 'view' ? savedMode : 'edit';
			vimEnabled = localStorage.getItem('magpie-vim-mode') === 'true';
		} catch {
			// ignore storage errors
		} finally {
			workspaceReady = true;
		}

		const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
		const handleMediaChange = () => {
			if (themePreference === 'system') applyTheme('system');
		};
		mediaQuery.addEventListener('change', handleMediaChange);

		const handleGlobalKeydown = (e: KeyboardEvent) => {
			const mod = e.metaKey || e.ctrlKey;
			if (mod && e.key.toLowerCase() === 'k') {
				e.preventDefault();
				if (searchOpen) closeSearchModal();
				else openSearchModal();
			} else if (mod && e.key.toLowerCase() === 's') {
				e.preventDefault();
				void flushPendingSave();
			} else if (mod && e.key === '\\') {
				e.preventDefault();
				toggleDesktopSidebar();
			}
		};
		window.addEventListener('keydown', handleGlobalKeydown);

		const handleBeforeUnload = () => {
			if (pendingSaveNoteId) void flushPendingSave();
		};
		window.addEventListener('beforeunload', handleBeforeUnload);

		return () => {
			mediaQuery.removeEventListener('change', handleMediaChange);
			window.removeEventListener('keydown', handleGlobalKeydown);
			window.removeEventListener('beforeunload', handleBeforeUnload);
		};
	});

	function openSidebarPeek() {
		if (peekCloseTimer) {
			clearTimeout(peekCloseTimer);
			peekCloseTimer = null;
		}
		if (!sidebarOpen) sidebarPeek = true;
	}

	function scheduleCloseSidebarPeek() {
		if (peekCloseTimer) clearTimeout(peekCloseTimer);
		peekCloseTimer = setTimeout(() => {
			const activeEl = document.activeElement;
			if (
				peekContainerEl &&
				activeEl instanceof HTMLElement &&
				peekContainerEl.contains(activeEl) &&
				(activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')
			) {
				return;
			}
			sidebarPeek = false;
		}, 180);
	}

	function toggleDesktopSidebar() {
		if (peekCloseTimer) {
			clearTimeout(peekCloseTimer);
			peekCloseTimer = null;
		}
		sidebarPeek = false;
		sidebarOpen = !sidebarOpen;
	}

	function showToast(message: string, undo?: () => void, duration?: number) {
		if (toastTimer) clearTimeout(toastTimer);
		toast = { message, undo };
		const timeout = duration ?? (undo ? 4500 : 2200);
		toastTimer = setTimeout(() => {
			toast = null;
		}, timeout);
	}

	function openSearchModal() {
		const active = document.activeElement;
		searchReturnEl =
			active instanceof HTMLElement && active.matches('input[aria-label="Note title"]')
				? active
				: null;
		sidebarPeek = false;
		mobileSidebarOpen = false;
		searchOpen = true;
	}

	function closeSearchModal(noteSelected = false) {
		if (!searchOpen && !noteSelected) return;
		searchOpen = false;
		const returnTarget = noteSelected ? null : searchReturnEl;
		searchReturnEl = null;
		void tick().then(() => {
			if (returnTarget && returnTarget.isConnected) {
				returnTarget.focus();
			} else {
				markdownEditorRef?.focusEditor();
			}
		});
	}

	let descendantsByFolder = $derived(buildDescendantsByFolder(folders));
	let activeNotes = $derived(notes.filter((n) => !n.deletedAt));
	let trashedNotes = $derived(
		notes.filter((n) => Boolean(n.deletedAt)).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
	);
	let folderNoteCounts = $derived(
		computeFolderNoteCounts(folders, activeNotes, descendantsByFolder)
	);
	let selectedNote = $derived(notes.find((n) => n.id === selectedNoteId) ?? null);

	async function flushPendingSave() {
		if (saveTimer) {
			clearTimeout(saveTimer);
			saveTimer = null;
		}
		const noteId = pendingSaveNoteId;
		if (!noteId) return;
		pendingSaveNoteId = null;

		const target = notes.find((n) => n.id === noteId);
		if (!target || target.deletedAt) return;

		saveState = 'saving';
		try {
			const updated = await patchNoteApi(noteId, {
				title: target.title,
				content: target.content
			});
			if (!updated) throw new Error('Save failed');
			if (pendingSaveNoteId !== noteId) {
				notes = notes.map((n) =>
					n.id === noteId ? { ...n, updatedAt: updated.updatedAt } : n
				);
				saveState = 'saved';
			}
		} catch {
			saveState = 'error';
		}
	}

	function scheduleSave(noteId: string) {
		pendingSaveNoteId = noteId;
		saveState = 'saving';
		if (saveTimer) clearTimeout(saveTimer);
		saveTimer = setTimeout(() => void flushPendingSave(), 450);
	}

	async function handleSelectNote(noteId: string) {
		if (pendingSaveNoteId && pendingSaveNoteId !== noteId) {
			await flushPendingSave();
		}
		selectedNoteId = noteId;
		const target = notes.find((n) => n.id === noteId);
		if (target && !target.deletedAt && target.folderId) {
			activeFolderId = target.folderId;
			expandedIds = addFolderAncestors(expandedIds, folders, target.folderId);
		}
		mobileSidebarOpen = false;
	}

	function handleToggleExpand(folderId: string) {
		activeFolderId = folderId;
		const next = new Set(expandedIds);
		if (next.has(folderId)) next.delete(folderId);
		else next.add(folderId);
		expandedIds = next;
	}

	async function handleCreateFolder(name: string, parentId: string | null) {
		const created = await createFolderApi(name, parentId);
		if (!created) {
			showToast('Could not create folder');
			return;
		}
		folders = [...folders, created].sort((a, b) => {
			if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
			return a.name.localeCompare(b.name);
		});
		activeFolderId = created.id;
		expandedIds = addFolderAncestors(expandedIds, folders, created.id);
	}

	async function handleRenameFolder(folderId: string, newName: string) {
		const prev = folders;
		folders = folders.map((f) => (f.id === folderId ? { ...f, name: newName } : f));
		const ok = await renameFolderApi(folderId, newName);
		if (!ok) {
			folders = prev;
			showToast('Could not rename folder');
		}
	}

	function handleRequestDeleteFolder(targetFolder: FolderDTO) {
		confirmModal = {
			title: `Delete "${targetFolder.name}"?`,
			description:
				'This folder and any subfolders will be deleted. Notes inside will be moved to Recently Deleted.',
			confirmLabel: 'Delete Folder',
			destructive: true,
			onConfirm: async () => {
				const result = await deleteFolderApi(targetFolder.id);
				if (!result) {
					showToast('Could not delete folder');
					return;
				}
				const deletedSet = new Set(result.deletedFolderIds);
				const trashedSet = new Set(result.trashedNoteIds);
				const now = Date.now();
				folders = folders.filter((f) => !deletedSet.has(f.id));
				notes = notes.map((n) =>
					trashedSet.has(n.id)
						? { ...n, folderId: null, isPinned: false, deletedAt: now, updatedAt: now }
						: n
				);
				if (activeFolderId && deletedSet.has(activeFolderId)) {
					activeFolderId = folders.find((f) => f.isDefault)?.id ?? folders[0]?.id ?? null;
				}
				if (selectedNoteId && trashedSet.has(selectedNoteId)) {
					selectedNoteId = notes.find((n) => !n.deletedAt)?.id ?? null;
				}
				showToast(`Deleted "${targetFolder.name}"`);
			}
		};
	}

	async function handleCreateNote(folderId?: string | null) {
		await flushPendingSave();
		const targetFolderId =
			folderId ?? activeFolderId ?? folders.find((f) => f.isDefault)?.id ?? null;
		const created = await createNoteApi(targetFolderId);
		if (!created) {
			showToast('Could not create note');
			return;
		}
		notes = [created, ...notes];
		selectedNoteId = created.id;
		activeFolderId = created.folderId;
		expandedIds = addFolderAncestors(expandedIds, folders, created.folderId);
		editorMode = 'edit';
		mobileSidebarOpen = false;
	}

	function handleTitleChange(title: string) {
		if (!selectedNote || selectedNote.deletedAt) return;
		const id = selectedNote.id;
		notes = notes.map((n) => (n.id === id ? { ...n, title, updatedAt: Date.now() } : n));
		scheduleSave(id);
	}

	function handleContentChange(content: string) {
		if (!selectedNote || selectedNote.deletedAt) return;
		const id = selectedNote.id;
		notes = notes.map((n) => (n.id === id ? { ...n, content, updatedAt: Date.now() } : n));
		scheduleSave(id);
	}

	async function handleTogglePin(target: NoteDTO) {
		const nextPinned = !target.isPinned;
		notes = notes.map((n) => (n.id === target.id ? { ...n, isPinned: nextPinned } : n));
		const updated = await patchNoteApi(target.id, { isPinned: nextPinned });
		if (!updated) {
			notes = notes.map((n) => (n.id === target.id ? { ...n, isPinned: !nextPinned } : n));
			showToast('Could not update pin status');
		}
	}

	async function handleMoveNoteToFolder(target: NoteDTO, folderId: string) {
		if (target.folderId === folderId) return;
		const noteId = target.id;
		const prevFolderId = target.folderId;
		notes = notes.map((n) => (n.id === noteId ? { ...n, folderId } : n));
		if (selectedNoteId === noteId) {
			activeFolderId = folderId;
		}
		expandedIds = addFolderAncestors(expandedIds, folders, folderId);
		const updated = await patchNoteApi(noteId, { folderId });
		if (!updated) {
			notes = notes.map((n) => (n.id === noteId ? { ...n, folderId: prevFolderId } : n));
			showToast('Could not move note');
			return;
		}
		const folderName = folders.find((f) => f.id === folderId)?.name;
		if (folderName) showToast(`Moved to "${folderName}"`);
	}

	async function handleMoveFolderToParent(target: FolderDTO, parentId: string | null) {
		if (target.parentId === parentId) return;
		const prevFolders = folders;
		folders = folders.map((f) => (f.id === target.id ? { ...f, parentId } : f));
		if (parentId) {
			expandedIds = addFolderAncestors(expandedIds, folders, parentId);
		}
		const updated = await moveFolderApi(target.id, parentId);
		if (!updated) {
			folders = prevFolders;
			showToast('Could not move folder');
			return;
		}
		folders = folders.map((f) => (f.id === updated.id ? updated : f));
		if (parentId) {
			const parentName = folders.find((f) => f.id === parentId)?.name;
			showToast(parentName ? `Moved to "${parentName}"` : 'Folder moved');
		} else {
			showToast(`Moved "${target.name}" to Top Level`);
		}
	}

	async function handleSoftDeleteNote(target: NoteDTO) {
		if (pendingSaveNoteId === target.id) await flushPendingSave();
		const now = Date.now();
		notes = notes.map((n) =>
			n.id === target.id ? { ...n, deletedAt: now, isPinned: false, updatedAt: now } : n
		);
		if (selectedNoteId === target.id) {
			selectedNoteId = notes.find((n) => !n.deletedAt && n.id !== target.id)?.id ?? null;
		}

		const ok = await deleteNoteApi(target.id);
		if (!ok) {
			notes = notes.map((n) => (n.id === target.id ? target : n));
			showToast('Could not delete note');
			return;
		}

		showToast('Moved to Recently Deleted', () => {
			void handleRestoreNote(target);
		});
	}

	async function handleRestoreNote(target: NoteDTO) {
		const restored = await restoreNoteApi(target.id);
		if (!restored) {
			showToast('Could not recover note');
			return;
		}
		notes = notes.map((n) => (n.id === restored.id ? restored : n));
		expandedIds = addFolderAncestors(expandedIds, folders, restored.folderId);
		showToast('Note recovered');
	}

	function handleRequestPermanentDelete(target: NoteDTO) {
		confirmModal = {
			title: 'Delete note permanently?',
			description: `"${target.title.trim() || 'Untitled Note'}" will be permanently deleted and cannot be recovered.`,
			confirmLabel: 'Delete Permanently',
			destructive: true,
			onConfirm: async () => {
				const ok = await deleteNoteApi(target.id, true);
				if (!ok) {
					showToast('Could not permanently delete note');
					return;
				}
				notes = notes.filter((n) => n.id !== target.id);
				if (selectedNoteId === target.id) {
					selectedNoteId = notes.find((n) => !n.deletedAt)?.id ?? null;
				}
				showToast('Note permanently deleted');
			}
		};
	}

	function handleRequestEmptyTrash() {
		confirmModal = {
			title: 'Empty Recently Deleted?',
			description: `All ${trashedNotes.length} deleted ${trashedNotes.length === 1 ? 'note' : 'notes'} will be permanently removed. This cannot be undone.`,
			confirmLabel: 'Empty Trash',
			destructive: true,
			onConfirm: async () => {
				const ok = await emptyTrashApi();
				if (!ok) {
					showToast('Could not empty trash');
					return;
				}
				const currentTrashed = Boolean(selectedNote?.deletedAt);
				notes = notes.filter((n) => !n.deletedAt);
				if (currentTrashed) {
					selectedNoteId = notes.find((n) => !n.deletedAt)?.id ?? null;
				}
				showToast('Recently Deleted emptied');
			}
		};
	}

	function handleToggleVim() {
		vimEnabled = !vimEnabled;
		try {
			localStorage.setItem('magpie-vim-mode', String(vimEnabled));
		} catch {
			// ignore storage errors
		}
		showToast(vimEnabled ? 'Vim mode enabled' : 'Vim mode disabled');
	}

	function handleModeChange(next: EditorMode) {
		if (next === 'view') void flushPendingSave();
		editorMode = next;
		try {
			localStorage.setItem('magpie-editor-mode', next);
		} catch {
			// ignore storage errors
		}
	}
</script>

{#snippet sidebarView(opts: { fullWidth?: boolean; safeArea?: boolean; onClose?: () => void })}
	<Sidebar
		user={data.user}
		{folders}
		{activeNotes}
		{trashedNotes}
		{folderNoteCounts}
		{activeFolderId}
		{selectedNoteId}
		{expandedIds}
		{themePreference}
		{vimEnabled}
		fullWidth={opts.fullWidth}
		safeArea={opts.safeArea}
		onClose={opts.onClose}
		onOpenSearch={openSearchModal}
		onToggleExpand={handleToggleExpand}
		onSelectNote={handleSelectNote}
		onCreateNote={handleCreateNote}
		onCreateFolder={handleCreateFolder}
		onRenameFolder={handleRenameFolder}
		onMoveFolder={(folder) => {
			moveFolderTarget = folder;
			moveFolderOpen = true;
		}}
		onDeleteFolder={handleRequestDeleteFolder}
		onTogglePinNote={handleTogglePin}
		onMoveNote={(note) => {
			moveNoteTarget = note;
			moveNoteOpen = true;
		}}
		onDeleteNote={handleSoftDeleteNote}
		onRestoreNote={handleRestoreNote}
		onPermanentDeleteNote={handleRequestPermanentDelete}
		onEmptyTrash={handleRequestEmptyTrash}
		onChangeTheme={applyTheme}
		onToggleVim={handleToggleVim}
	/>
{/snippet}

<svelte:head>
	<title>
		{selectedNote?.title.trim() ? `${selectedNote.title.trim()} — Magpie Notes` : 'Magpie Notes'}
	</title>
</svelte:head>

<div class="relative flex h-dvh w-screen overflow-hidden bg-[var(--notes-editor)] text-[var(--notes-text)]">
	{#if !workspaceReady}
		<WorkspaceLoading />
	{:else}
		<!-- Single Unified Desktop Sidebar (smooth animated collapse/expand) -->
		<div
			class="hidden h-full shrink-0 overflow-hidden transition-[width,opacity] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] md:block {sidebarOpen
				? 'w-72 opacity-100 lg:w-80'
				: 'pointer-events-none w-0 opacity-0'}"
			aria-hidden={!sidebarOpen}
		>
			{@render sidebarView({})}
		</div>

		{#if !sidebarOpen}
			<!-- Invisible left-edge hover trigger when sidebar is closed -->
			<div
				onmouseenter={openSidebarPeek}
				class="fixed top-0 bottom-0 left-0 z-30 hidden w-4 md:block"
				aria-hidden="true"
			></div>

			<!-- Floating hover-to-peek sidebar -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				bind:this={peekContainerEl}
				onmouseenter={openSidebarPeek}
				onmouseleave={scheduleCloseSidebarPeek}
				onfocusout={(e) => {
					const nextFocused = e.relatedTarget as Node | null;
					if (
						sidebarPeek &&
						peekContainerEl &&
						!peekContainerEl.matches(':hover') &&
						(!nextFocused || !peekContainerEl.contains(nextFocused))
					) {
						scheduleCloseSidebarPeek();
					}
				}}
				class="fixed top-[calc(0.5rem+env(safe-area-inset-top))] bottom-[calc(0.5rem+env(safe-area-inset-bottom))] left-[calc(0.5rem+env(safe-area-inset-left))] z-40 hidden overflow-hidden rounded-2xl border border-[var(--notes-border)] bg-[var(--notes-sidebar)] shadow-2xl shadow-black/15 transition-[transform,opacity] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] md:block dark:shadow-black/50 {sidebarPeek
					? 'translate-x-0 opacity-100'
					: 'pointer-events-none -translate-x-[calc(100%+16px)] opacity-0'}"
			>
				{@render sidebarView({ safeArea: false })}
			</div>
		{/if}

		<!-- Mobile Full-Screen Sidebar View (slides in from left and glides back left on close) -->
		{#if mobileSidebarOpen}
			<div
				transition:fade={{ duration: 220, easing: cubicOut }}
				class="fixed inset-0 z-40 bg-black/30 md:hidden dark:bg-black/50"
				aria-hidden="true"
			></div>
			<div
				in:fly={{ x: '-100%', opacity: 1, duration: 280, easing: cubicOut }}
				out:fly={{ x: '-100%', opacity: 1, duration: 240, easing: cubicOut }}
				class="fixed inset-0 z-40 flex h-dvh w-screen flex-col bg-[var(--notes-sidebar)] shadow-2xl shadow-black/25 will-change-transform md:hidden dark:shadow-black/60"
				role="dialog"
				aria-modal="true"
				aria-label="Folders and notes"
				tabindex="-1"
			>
				{@render sidebarView({ fullWidth: true, onClose: () => (mobileSidebarOpen = false) })}
			</div>
		{/if}

		<!-- Main Note Editor / Live Preview Pane -->
		<div class="flex h-full min-w-0 flex-1">
			<MarkdownEditor
				bind:this={markdownEditorRef}
				note={selectedNote}
				{folders}
				mode={editorMode}
				{saveState}
				{sidebarOpen}
				{vimEnabled}
				onToggleSidebar={toggleDesktopSidebar}
				onOpenMobileSidebar={() => (mobileSidebarOpen = true)}
				onModeChange={handleModeChange}
				onTitleChange={handleTitleChange}
				onContentChange={handleContentChange}
				onSaveNow={() => {
					void flushPendingSave();
					showToast('Saved');
				}}
				onMoveFolder={(folderId) => selectedNote && void handleMoveNoteToFolder(selectedNote, folderId)}
				onTogglePin={() => selectedNote && handleTogglePin(selectedNote)}
				onDelete={() => selectedNote && handleSoftDeleteNote(selectedNote)}
				onRestore={() => selectedNote && handleRestoreNote(selectedNote)}
				onPermanentDelete={() => selectedNote && handleRequestPermanentDelete(selectedNote)}
				onCreateNote={() => handleCreateNote(activeFolderId)}
				onNotify={(message, duration) =>
					showToast(message, undefined, duration ? Math.min(Math.max(duration, 1400), 2800) : 2000)
				}
			/>
		</div>
	{/if}
</div>

<!-- Centered Cmd+K Quick Search Modal -->
<SearchModal
	open={searchOpen}
	notes={activeNotes}
	{folders}
	{selectedNoteId}
	onClose={() => closeSearchModal(false)}
	onSelectNote={async (noteId) => {
		closeSearchModal(true);
		await handleSelectNote(noteId);
		await tick();
		markdownEditorRef?.focusEditor();
	}}
/>

<ConfirmDialog modal={confirmModal} onClose={() => (confirmModal = null)} />

<MoveFolderModal
	open={moveFolderOpen}
	folder={moveFolderTarget}
	{folders}
	{descendantsByFolder}
	onClose={() => (moveFolderOpen = false)}
	onSelectParent={(parentId) => {
		const target = moveFolderTarget;
		moveFolderOpen = false;
		if (target) void handleMoveFolderToParent(target, parentId);
	}}
/>

<MoveNoteModal
	open={moveNoteOpen}
	note={moveNoteTarget}
	{folders}
	onClose={() => (moveNoteOpen = false)}
	onSelectFolder={(folderId) => {
		const target = moveNoteTarget;
		moveNoteOpen = false;
		if (target) void handleMoveNoteToFolder(target, folderId);
	}}
/>

<!-- Minimal Floating Toast (always above the floating edit dock) -->
{#if toast}
	<div
		transition:fly={{ y: 8, duration: 160, easing: cubicOut }}
		role="status"
		aria-live="polite"
		class="fixed right-4 bottom-[calc(var(--mobile-bar-bottom)+4rem)] z-[60] flex max-w-[min(90vw,22rem)] items-center gap-2.5 rounded-full border border-[var(--notes-border)] bg-[var(--notes-toolbar)] px-4 py-2 text-[13px] font-medium text-[var(--notes-text)] shadow-md shadow-black/10 backdrop-blur-xl md:right-5 dark:shadow-black/45 {editorMode ===
			'edit' &&
		selectedNote &&
		!selectedNote.deletedAt
			? 'md:bottom-[5.75rem]'
			: 'md:bottom-5'}"
	>
		<span class="truncate">{toast.message}</span>
		{#if toast.undo}
			<button
				type="button"
				onclick={() => {
					toast?.undo?.();
					toast = null;
				}}
				class="shrink-0 font-semibold text-[var(--notes-accent)] hover:underline"
			>
				Undo
			</button>
		{/if}
	</div>
{/if}
