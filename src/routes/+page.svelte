<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { fade, fly, scale } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import type { PageData } from './$types';
	import type { EditorMode, FolderDTO, NoteDTO, ThemePreference } from '#lib/types.ts';
	import Sidebar from '#lib/components/Sidebar.svelte';
	import MarkdownEditor from '#lib/components/MarkdownEditor.svelte';
	import SearchModal from '#lib/components/SearchModal.svelte';

	let { data }: { data: PageData } = $props();

	// Workspace state (initialized synchronously from SSR data so empty state never flashes)
	const initialFirstActive = untrack(() => data.notes.find((n) => !n.deletedAt) ?? null);
	let folders = $state<FolderDTO[]>(untrack(() => data.folders));
	let notes = $state<NoteDTO[]>(untrack(() => data.notes));
	let activeFolderId = $state<string | null>(
		initialFirstActive?.folderId ?? untrack(() => data.folders[0]?.id ?? null)
	);
	let selectedNoteId = $state<string | null>(initialFirstActive?.id ?? null);
	let searchOpen = $state(false);
	let editorMode = $state<EditorMode>('edit');
	let workspaceReady = $state(false);
	let sidebarOpen = $state(true);
	let sidebarPeek = $state(false);
	let mobileSidebarOpen = $state(false);
	let peekContainerEl: HTMLDivElement | undefined = $state();
	let peekCloseTimer: ReturnType<typeof setTimeout> | null = null;

	let expandedIds = $state<Set<string>>(new Set(untrack(() => data.folders.map((f) => f.id))));
	let saveState = $state<'saved' | 'saving' | 'error'>('saved');

	// Theme & editor preferences
	let themePreference = $state<ThemePreference>('system');
	let vimEnabled = $state(false);

	// Toast notification (with optional undo)
	let toast = $state<{ message: string; undo?: () => void } | null>(null);
	let toastTimer: ReturnType<typeof setTimeout> | null = null;

	// Confirmation dialog state
	let confirmModal = $state<{
		title: string;
		description: string;
		confirmLabel: string;
		destructive?: boolean;
		onConfirm: () => Promise<void>;
	} | null>(null);
	let confirmBusy = $state(false);
	let markdownEditorRef: MarkdownEditor | undefined = $state();
	let searchReturnEl: HTMLElement | null = null;

	// Auto-save debounce state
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

			// Expand folders by default so notes inside folders are immediately visible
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
			if (themePreference === 'system') {
				applyTheme('system');
			}
		};
		mediaQuery.addEventListener('change', handleMediaChange);

		const handleGlobalKeydown = (e: KeyboardEvent) => {
			const mod = e.metaKey || e.ctrlKey;
			if (mod && e.key.toLowerCase() === 'k') {
				e.preventDefault();
				if (searchOpen) {
					closeSearchModal();
				} else {
					openSearchModal();
				}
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
			if (pendingSaveNoteId) {
				void flushPendingSave();
			}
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
		if (!sidebarOpen) {
			sidebarPeek = true;
		}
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

	function expandFolderAndAncestors(folderId: string | null) {
		if (!folderId) return;
		const folderById = new Map(folders.map((f) => [f.id, f]));
		const next = new Set(expandedIds);
		let curr: string | null = folderId;
		while (curr) {
			next.add(curr);
			curr = folderById.get(curr)?.parentId ?? null;
		}
		expandedIds = next;
	}

	// Build folder descendant lookup for accurate recursive counts
	let descendantsByFolder = $derived.by(() => {
		const childrenMap = new Map<string, string[]>();
		for (const f of folders) {
			if (!f.parentId) continue;
			const list = childrenMap.get(f.parentId) ?? [];
			list.push(f.id);
			childrenMap.set(f.parentId, list);
		}

		const result = new Map<string, Set<string>>();
		for (const f of folders) {
			const set = new Set<string>();
			const stack = [f.id];
			while (stack.length > 0) {
				const id = stack.pop()!;
				if (set.has(id)) continue;
				set.add(id);
				for (const childId of childrenMap.get(id) ?? []) {
					stack.push(childId);
				}
			}
			result.set(f.id, set);
		}
		return result;
	});

	let activeNotes = $derived(notes.filter((n) => !n.deletedAt));
	let trashedNotes = $derived(
		notes.filter((n) => Boolean(n.deletedAt)).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
	);

	let folderNoteCounts = $derived.by(() => {
		const counts = new Map<string, number>();
		const defaultId = folders.find((f) => f.isDefault)?.id ?? null;
		const folderIdSet = new Set(folders.map((f) => f.id));

		for (const f of folders) {
			const subtree = descendantsByFolder.get(f.id) ?? new Set([f.id]);
			let count = 0;
			for (const n of activeNotes) {
				const resolvedFolderId =
					n.folderId && folderIdSet.has(n.folderId) ? n.folderId : defaultId;
				if (resolvedFolderId && subtree.has(resolvedFolderId)) count++;
			}
			counts.set(f.id, count);
		}
		return counts;
	});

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
			const res = await fetch(`/api/notes/${noteId}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					title: target.title,
					content: target.content
				})
			});
			if (!res.ok) throw new Error('Save failed');
			const payload = (await res.json()) as { note: NoteDTO };
			if (pendingSaveNoteId !== noteId) {
				notes = notes.map((n) =>
					n.id === noteId ? { ...n, updatedAt: payload.note.updatedAt } : n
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
		saveTimer = setTimeout(() => {
			void flushPendingSave();
		}, 450);
	}

	async function handleSelectNote(noteId: string) {
		if (pendingSaveNoteId && pendingSaveNoteId !== noteId) {
			await flushPendingSave();
		}
		selectedNoteId = noteId;
		const target = notes.find((n) => n.id === noteId);
		if (target && !target.deletedAt && target.folderId) {
			activeFolderId = target.folderId;
			expandFolderAndAncestors(target.folderId);
		}
		mobileSidebarOpen = false;
	}

	function handleToggleExpand(folderId: string) {
		activeFolderId = folderId;
		const next = new Set(expandedIds);
		if (next.has(folderId)) {
			next.delete(folderId);
		} else {
			next.add(folderId);
		}
		expandedIds = next;
	}

	async function handleCreateFolder(name: string, parentId: string | null) {
		const res = await fetch('/api/folders', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ name, parentId })
		});
		if (!res.ok) {
			showToast('Could not create folder');
			return;
		}
		const { folder: created } = (await res.json()) as { folder: FolderDTO };
		folders = [...folders, created].sort((a, b) => {
			if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
			return a.name.localeCompare(b.name);
		});
		activeFolderId = created.id;
		expandFolderAndAncestors(created.id);
	}

	async function handleRenameFolder(folderId: string, newName: string) {
		const prev = folders;
		folders = folders.map((f) => (f.id === folderId ? { ...f, name: newName } : f));
		const res = await fetch(`/api/folders/${folderId}`, {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ name: newName })
		});
		if (!res.ok) {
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
				const res = await fetch(`/api/folders/${targetFolder.id}`, { method: 'DELETE' });
				if (!res.ok) {
					showToast('Could not delete folder');
					return;
				}
				const { deletedFolderIds, trashedNoteIds } = (await res.json()) as {
					deletedFolderIds: string[];
					trashedNoteIds: string[];
				};
				const deletedSet = new Set(deletedFolderIds);
				const trashedSet = new Set(trashedNoteIds);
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

		const res = await fetch('/api/notes', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ folderId: targetFolderId, title: '', content: '' })
		});
		if (!res.ok) {
			showToast('Could not create note');
			return;
		}
		const { note: created } = (await res.json()) as { note: NoteDTO };
		notes = [created, ...notes];
		selectedNoteId = created.id;
		activeFolderId = created.folderId;
		expandFolderAndAncestors(created.folderId);
		editorMode = 'edit';
		mobileSidebarOpen = false;
	}

	function handleTitleChange(title: string) {
		if (!selectedNote || selectedNote.deletedAt) return;
		const id = selectedNote.id;
		const now = Date.now();
		notes = notes.map((n) => (n.id === id ? { ...n, title, updatedAt: now } : n));
		scheduleSave(id);
	}

	function handleContentChange(content: string) {
		if (!selectedNote || selectedNote.deletedAt) return;
		const id = selectedNote.id;
		const now = Date.now();
		notes = notes.map((n) => (n.id === id ? { ...n, content, updatedAt: now } : n));
		scheduleSave(id);
	}

	async function handleTogglePin(target: NoteDTO) {
		const nextPinned = !target.isPinned;
		notes = notes.map((n) => (n.id === target.id ? { ...n, isPinned: nextPinned } : n));
		const res = await fetch(`/api/notes/${target.id}`, {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ isPinned: nextPinned })
		});
		if (!res.ok) {
			notes = notes.map((n) => (n.id === target.id ? { ...n, isPinned: !nextPinned } : n));
			showToast('Could not update pin status');
		}
	}

	async function handleMoveFolder(folderId: string) {
		if (!selectedNote) return;
		const noteId = selectedNote.id;
		const prevFolderId = selectedNote.folderId;
		notes = notes.map((n) => (n.id === noteId ? { ...n, folderId } : n));
		activeFolderId = folderId;
		expandFolderAndAncestors(folderId);
		const res = await fetch(`/api/notes/${noteId}`, {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ folderId })
		});
		if (!res.ok) {
			notes = notes.map((n) => (n.id === noteId ? { ...n, folderId: prevFolderId } : n));
			showToast('Could not move note');
			return;
		}
		const folderName = folders.find((f) => f.id === folderId)?.name;
		if (folderName) showToast(`Moved to "${folderName}"`);
	}

	async function handleSoftDeleteNote(target: NoteDTO) {
		if (pendingSaveNoteId === target.id) {
			await flushPendingSave();
		}
		const now = Date.now();
		notes = notes.map((n) =>
			n.id === target.id ? { ...n, deletedAt: now, isPinned: false, updatedAt: now } : n
		);
		if (selectedNoteId === target.id) {
			const nextActive = notes.find((n) => !n.deletedAt && n.id !== target.id);
			selectedNoteId = nextActive?.id ?? null;
		}

		const res = await fetch(`/api/notes/${target.id}`, { method: 'DELETE' });
		if (!res.ok) {
			notes = notes.map((n) => (n.id === target.id ? target : n));
			showToast('Could not delete note');
			return;
		}

		showToast('Moved to Recently Deleted', () => {
			void handleRestoreNote(target);
		});
	}

	async function handleRestoreNote(target: NoteDTO) {
		const res = await fetch(`/api/notes/${target.id}/restore`, { method: 'POST' });
		if (!res.ok) {
			showToast('Could not recover note');
			return;
		}
		const { note: restored } = (await res.json()) as { note: NoteDTO };
		notes = notes.map((n) => (n.id === restored.id ? restored : n));
		expandFolderAndAncestors(restored.folderId);
		showToast('Note recovered');
	}

	function handleRequestPermanentDelete(target: NoteDTO) {
		confirmModal = {
			title: 'Delete note permanently?',
			description: `"${target.title.trim() || 'Untitled Note'}" will be permanently deleted and cannot be recovered.`,
			confirmLabel: 'Delete Permanently',
			destructive: true,
			onConfirm: async () => {
				const res = await fetch(`/api/notes/${target.id}?permanent=true`, { method: 'DELETE' });
				if (!res.ok) {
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
				const res = await fetch('/api/trash/empty', { method: 'POST' });
				if (!res.ok) {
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
		if (next === 'view') {
			void flushPendingSave();
		}
		editorMode = next;
		try {
			localStorage.setItem('magpie-editor-mode', next);
		} catch {
			// ignore storage errors
		}
	}
</script>

<svelte:head>
	<title>
		{selectedNote?.title.trim() ? `${selectedNote.title.trim()} — Magpie Notes` : 'Magpie Notes'}
	</title>
</svelte:head>

<div class="relative flex h-dvh w-screen overflow-hidden bg-[var(--notes-editor)] text-[var(--notes-text)]">
	{#if !workspaceReady}
		<!-- Initial Loading View (prevents flashing empty/unhydrated editor state) -->
		<div
			role="status"
			aria-label="Loading notes"
			class="flex h-full w-full flex-col items-center justify-center gap-3.5 bg-[var(--notes-editor)] px-6 text-center select-none"
		>
			<div
				class="flex h-12 w-12 flex-col overflow-hidden rounded-2xl border border-black/10 bg-white shadow-sm dark:border-white/10 dark:bg-[#2a2a2e]"
			>
				<div class="h-3.5 w-full bg-gradient-to-b from-[#facc15] to-[#eab308]"></div>
				<div class="flex flex-1 flex-col justify-center gap-1 px-2">
					<div class="h-[2px] w-full rounded-full bg-black/20 dark:bg-white/25"></div>
					<div class="h-[2px] w-3/4 rounded-full bg-black/15 dark:bg-white/20"></div>
				</div>
			</div>
			<div class="flex items-center gap-2 text-xs font-medium text-[var(--notes-text-muted)]">
				<span
					class="h-3 w-3 animate-spin rounded-full border-2 border-[var(--notes-border)] border-t-[var(--notes-accent)]"
					aria-hidden="true"
				></span>
				<span>Loading notes…</span>
			</div>
		</div>
	{:else}
	<!-- Single Unified Desktop Sidebar (smooth animated collapse/expand) -->
	<div
		class="hidden h-full shrink-0 overflow-hidden transition-[width,opacity] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] md:block {sidebarOpen
			? 'w-72 opacity-100 lg:w-80'
			: 'pointer-events-none w-0 opacity-0'}"
		aria-hidden={!sidebarOpen}
	>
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
			onOpenSearch={openSearchModal}
			onToggleExpand={handleToggleExpand}
			onSelectNote={handleSelectNote}
			onCreateNote={handleCreateNote}
			onCreateFolder={handleCreateFolder}
			onRenameFolder={handleRenameFolder}
			onDeleteFolder={handleRequestDeleteFolder}
			onTogglePinNote={handleTogglePin}
			onDeleteNote={handleSoftDeleteNote}
			onRestoreNote={handleRestoreNote}
			onPermanentDeleteNote={handleRequestPermanentDelete}
			onEmptyTrash={handleRequestEmptyTrash}
			onChangeTheme={applyTheme}
			onToggleVim={handleToggleVim}
		/>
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
				safeArea={false}
				onOpenSearch={openSearchModal}
				onToggleExpand={handleToggleExpand}
				onSelectNote={handleSelectNote}
				onCreateNote={handleCreateNote}
				onCreateFolder={handleCreateFolder}
				onRenameFolder={handleRenameFolder}
				onDeleteFolder={handleRequestDeleteFolder}
				onTogglePinNote={handleTogglePin}
				onDeleteNote={handleSoftDeleteNote}
				onRestoreNote={handleRestoreNote}
				onPermanentDeleteNote={handleRequestPermanentDelete}
				onEmptyTrash={handleRequestEmptyTrash}
				onChangeTheme={applyTheme}
				onToggleVim={handleToggleVim}
			/>
		</div>
	{/if}

	<!-- Mobile Full-Screen Sidebar View -->
	{#if mobileSidebarOpen}
		<div
			transition:fly={{ y: 18, duration: 220, easing: cubicOut }}
			class="fixed inset-0 z-40 flex h-dvh w-screen flex-col bg-[var(--notes-sidebar)] md:hidden"
			role="dialog"
			aria-modal="true"
			aria-label="Folders and notes"
			tabindex="-1"
		>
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
				fullWidth={true}
				onClose={() => (mobileSidebarOpen = false)}
				onOpenSearch={openSearchModal}
				onToggleExpand={handleToggleExpand}
				onSelectNote={handleSelectNote}
				onCreateNote={handleCreateNote}
				onCreateFolder={handleCreateFolder}
				onRenameFolder={handleRenameFolder}
				onDeleteFolder={handleRequestDeleteFolder}
				onTogglePinNote={handleTogglePin}
				onDeleteNote={handleSoftDeleteNote}
				onRestoreNote={handleRestoreNote}
				onPermanentDeleteNote={handleRequestPermanentDelete}
				onEmptyTrash={handleRequestEmptyTrash}
				onChangeTheme={applyTheme}
				onToggleVim={handleToggleVim}
			/>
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
			onMoveFolder={handleMoveFolder}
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

<!-- Confirmation Dialog -->
{#if confirmModal}
	<div
		transition:fade={{ duration: 150 }}
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
		role="dialog"
		aria-modal="true"
		aria-labelledby="confirm-dialog-title"
	>
		<div
			transition:scale={{ start: 0.95, duration: 180, easing: cubicOut }}
			class="w-full max-w-sm rounded-2xl border border-[var(--notes-border)] bg-[var(--notes-editor)] p-5 shadow-2xl"
		>
			<h3 id="confirm-dialog-title" class="text-base font-semibold text-[var(--notes-text)]">
				{confirmModal.title}
			</h3>
			<p class="mt-2 text-sm leading-relaxed text-[var(--notes-text-secondary)]">
				{confirmModal.description}
			</p>
			<div class="mt-5 flex justify-end gap-2">
				<button
					type="button"
					disabled={confirmBusy}
					onclick={() => (confirmModal = null)}
					class="rounded-lg border border-[var(--notes-border)] bg-[var(--notes-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--notes-text)] transition hover:bg-[var(--notes-hover)]"
				>
					Cancel
				</button>
				<button
					type="button"
					disabled={confirmBusy}
					onclick={async () => {
						if (!confirmModal) return;
						confirmBusy = true;
						try {
							await confirmModal.onConfirm();
							confirmModal = null;
						} finally {
							confirmBusy = false;
						}
					}}
					class="rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white transition disabled:opacity-50 {confirmModal.destructive
						? 'bg-red-600 hover:bg-red-700'
						: 'bg-[var(--notes-accent)] hover:bg-[var(--notes-accent-hover)] dark:text-[#1c1c1e]'}"
				>
					{confirmBusy ? 'Working…' : confirmModal.confirmLabel}
				</button>
			</div>
		</div>
	</div>
{/if}

<!-- Minimal Floating Toast (always above the floating edit dock) -->
{#if toast}
	<div
		transition:fly={{ y: 8, duration: 160, easing: cubicOut }}
		role="status"
		aria-live="polite"
		class="fixed right-4 bottom-[calc(var(--mobile-bar-bottom)+3.75rem)] z-[60] flex max-w-[min(90vw,22rem)] items-center gap-2.5 rounded-full border border-[var(--notes-border)] bg-[var(--notes-toolbar)] px-3.5 py-1.5 text-xs font-medium text-[var(--notes-text)] shadow-md shadow-black/10 backdrop-blur-xl md:right-5 dark:shadow-black/45 {editorMode ===
			'edit' &&
		selectedNote &&
		!selectedNote.deletedAt
			? 'md:bottom-[5.5rem]'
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
