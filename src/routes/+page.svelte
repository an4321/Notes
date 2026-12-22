<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { fade, fly } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import type { PageData } from './$types';
	import type {
		AccentColor,
		AccentPreference,
		EditorMode,
		FolderDTO,
		NoteDTO,
		ThemePreference
	} from '#lib/types.ts';
	import {
		ACCENT_LAST_RANDOM_KEY,
		ACCENT_STORAGE_KEY,
		DEFAULT_ACCENT,
		applyAccentToDocument,
		isAccentColor,
		isAccentPreference,
		pickRandomAccent
	} from '#lib/accent.ts';
	import {
		addFolderAncestors,
		buildDescendantsByFolder,
		createFolderApi,
		createNoteApi,
		deleteFolderApi,
		deleteNoteApi,
		emptyTrashApi,
		fetchNoteApi,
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

	let isDesktop = $state(true);
	let searchOpen = $state(false);
	let editorMode = $state<EditorMode>('edit');
	let sidebarOpen = $state(true);
	let sidebarPeek = $state(false);
	let mobileSidebarOpen = $state(false);
	let peekContainerEl: HTMLDivElement | undefined = $state();
	let peekCloseTimer: ReturnType<typeof setTimeout> | null = null;

	let saveState = $state<'saved' | 'saving' | 'error'>('saved');
	let loadingNoteId = $state<string | null>(null);
	let failedLoadNoteId = $state<string | null>(null);
	let themePreference = $state<ThemePreference>('system');
	let accentPreference = $state<AccentPreference>(DEFAULT_ACCENT);
	let activeAccent = $state<AccentColor>(DEFAULT_ACCENT);
	let vimEnabled = $state(false);

	let toast = $state<{ message: string; undo?: () => void } | null>(null);
	let toastTimer: ReturnType<typeof setTimeout> | null = null;

	let confirmModal = $state<ConfirmModalConfig | null>(null);
	let moveFolderOpen = $state(false);
	let moveFolderTarget = $state<FolderDTO | null>(null);
	let moveNoteOpen = $state(false);
	let moveNoteTarget = $state<NoteDTO | null>(null);
	let markdownEditorRef: MarkdownEditor | undefined = $state();
	let newlyCreatedNoteId = $state<string | null>(null);
	let searchReturnEl: HTMLElement | null = null;

	let pendingSaveNoteId: string | null = null;
	let saveTimer: ReturnType<typeof setTimeout> | null = null;
	const saveVersionByNote = new Map<string, number>();
	const inFlightSaveByNote = new Map<string, Promise<void>>();
	const prefetchPromises = new Map<string, Promise<NoteDTO | null>>();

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

	function applyAccent(pref: AccentPreference) {
		accentPreference = pref;
		const resolved = pref === 'random' ? pickRandomAccent(activeAccent) : pref;
		activeAccent = resolved;
		applyAccentToDocument(pref, resolved);
		try {
			localStorage.setItem(ACCENT_STORAGE_KEY, pref);
			if (pref === 'random') {
				sessionStorage.setItem(ACCENT_LAST_RANDOM_KEY, resolved);
			}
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

			const savedAccent = localStorage.getItem(ACCENT_STORAGE_KEY);
			const nextAccentPref: AccentPreference = isAccentPreference(savedAccent)
				? savedAccent
				: DEFAULT_ACCENT;
			const domAccent = document.documentElement.dataset.accent;
			let resolvedAccent: AccentColor;
			if (nextAccentPref === 'random') {
				if (isAccentColor(domAccent)) {
					resolvedAccent = domAccent;
				} else {
					const lastRandom = sessionStorage.getItem(ACCENT_LAST_RANDOM_KEY);
					resolvedAccent = pickRandomAccent(isAccentColor(lastRandom) ? lastRandom : null);
					sessionStorage.setItem(ACCENT_LAST_RANDOM_KEY, resolvedAccent);
				}
			} else {
				resolvedAccent = nextAccentPref;
			}
			accentPreference = nextAccentPref;
			activeAccent = resolvedAccent;
			applyAccentToDocument(nextAccentPref, resolvedAccent);

			const savedMode = localStorage.getItem('magpie-editor-mode') as EditorMode | null;
			editorMode = savedMode === 'edit' || savedMode === 'view' ? savedMode : 'edit';
			vimEnabled = localStorage.getItem('magpie-vim-mode') === 'true';
		} catch {
			// ignore storage errors
		}

		const desktopQuery = window.matchMedia('(min-width: 768px)');
		const updateIsDesktop = () => {
			isDesktop = desktopQuery.matches;
			if (isDesktop) mobileSidebarOpen = false;
			else sidebarPeek = false;
		};
		updateIsDesktop();
		desktopQuery.addEventListener('change', updateIsDesktop);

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

		const handleBeforeUnload = (e: BeforeUnloadEvent) => {
			if (pendingSaveNoteId) {
				void flushPendingSave({ keepalive: true });
				e.preventDefault();
			}
		};
		const handlePageHide = () => {
			if (pendingSaveNoteId) void flushPendingSave({ keepalive: true });
		};
		const handleVisibilityChange = () => {
			if (document.visibilityState === 'hidden' && pendingSaveNoteId) {
				void flushPendingSave({ keepalive: true });
			}
		};

		window.addEventListener('beforeunload', handleBeforeUnload);
		window.addEventListener('pagehide', handlePageHide);
		document.addEventListener('visibilitychange', handleVisibilityChange);

		return () => {
			if (saveTimer) clearTimeout(saveTimer);
			if (toastTimer) clearTimeout(toastTimer);
			if (peekCloseTimer) clearTimeout(peekCloseTimer);
			desktopQuery.removeEventListener('change', updateIsDesktop);
			mediaQuery.removeEventListener('change', handleMediaChange);
			window.removeEventListener('keydown', handleGlobalKeydown);
			window.removeEventListener('beforeunload', handleBeforeUnload);
			window.removeEventListener('pagehide', handlePageHide);
			document.removeEventListener('visibilitychange', handleVisibilityChange);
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
	let selectedNote = $derived(notes.find((n) => n.id === selectedNoteId) ?? null);
	let isSelectedNoteLoading = $derived(
		Boolean(
			selectedNote &&
				selectedNote.contentLoaded === false &&
				failedLoadNoteId !== selectedNote.id
		)
	);
	let isSelectedNoteLoadError = $derived(
		Boolean(
			selectedNote &&
				selectedNote.contentLoaded === false &&
				failedLoadNoteId === selectedNote.id
		)
	);

	$effect(() => {
		const id = selectedNote?.id ?? null;
		const needsLoad = selectedNote?.contentLoaded === false;
		if (!id || !needsLoad) return;
		untrack(() => {
			if (failedLoadNoteId === id) return;
			loadingNoteId = id;
			void ensureNoteContentLoaded(id).finally(() => {
				if (loadingNoteId === id) loadingNoteId = null;
			});
		});
	});

	async function ensureNoteContentLoaded(noteId: string, forceRetry = false): Promise<void> {
		const existing = notes.find((n) => n.id === noteId);
		if (!existing || existing.contentLoaded !== false) return;

		if (forceRetry && failedLoadNoteId === noteId) {
			failedLoadNoteId = null;
		}

		let req = prefetchPromises.get(noteId);
		if (!req) {
			req = fetchNoteApi(noteId)
				.catch(() => null)
				.finally(() => {
					prefetchPromises.delete(noteId);
				});
			prefetchPromises.set(noteId, req);
		}

		const fetched = await req;
		if (!fetched) {
			if (selectedNoteId === noteId) {
				failedLoadNoteId = noteId;
			}
			return;
		}

		if (failedLoadNoteId === noteId) {
			failedLoadNoteId = null;
		}

		const target = notes.find((n) => n.id === noteId);
		if (target && target.contentLoaded === false) {
			target.content = fetched.content;
			target.snippet = fetched.snippet;
			target.contentLoaded = true;
		}
	}

	function handleRetryLoadNote() {
		if (!selectedNoteId) return;
		const id = selectedNoteId;
		loadingNoteId = id;
		void ensureNoteContentLoaded(id, true).finally(() => {
			if (loadingNoteId === id) loadingNoteId = null;
		});
	}

	function handlePrefetchNote(noteId: string) {
		void ensureNoteContentLoaded(noteId);
	}

	async function flushPendingSave(options?: { keepalive?: boolean }) {
		if (saveTimer) {
			clearTimeout(saveTimer);
			saveTimer = null;
		}
		const noteId = pendingSaveNoteId;
		if (!noteId) return;

		const target = notes.find((n) => n.id === noteId);
		if (!target || target.deletedAt || target.contentLoaded === false) {
			pendingSaveNoteId = null;
			return;
		}

		pendingSaveNoteId = null;
		const version = saveVersionByNote.get(noteId) ?? 0;
		const payload = { title: target.title, content: target.content };
		saveState = 'saving';

		// Keepalive flush on tab close/hide must fire synchronously without awaiting prior promises
		if (options?.keepalive) {
			try {
				await patchNoteApi(noteId, payload, { keepalive: true });
			} catch {
				// best-effort unload save
			}
			return;
		}

		const previous = inFlightSaveByNote.get(noteId) ?? Promise.resolve();
		const run = previous
			.catch(() => {})
			.then(async () => {
				const latestVersion = saveVersionByNote.get(noteId) ?? 0;
				// If a newer edit superseded this queued save, let the newer save handle it
				if (latestVersion !== version && pendingSaveNoteId === noteId) return;

				try {
					const updated = await patchNoteApi(noteId, payload);
					if (!updated) throw new Error('Save failed');

					const current = notes.find((n) => n.id === noteId);
					if (current) {
						current.updatedAt = updated.updatedAt;
						current.snippet = updated.snippet;
					}
					if ((saveVersionByNote.get(noteId) ?? 0) === version) {
						saveState = 'saved';
					}
				} catch {
					// Preserve pendingSaveNoteId so Cmd+S / note-switch can retry the failed save
					if (!pendingSaveNoteId) {
						pendingSaveNoteId = noteId;
					}
					saveState = 'error';
				}
			});

		inFlightSaveByNote.set(noteId, run);
		run.finally(() => {
			if (inFlightSaveByNote.get(noteId) === run) {
				inFlightSaveByNote.delete(noteId);
			}
		});

		await run;
	}

	function scheduleSave(noteId: string) {
		const nextVersion = (saveVersionByNote.get(noteId) ?? 0) + 1;
		saveVersionByNote.set(noteId, nextVersion);
		pendingSaveNoteId = noteId;
		saveState = 'saving';
		if (saveTimer) clearTimeout(saveTimer);
		saveTimer = setTimeout(() => void flushPendingSave(), 1500);
	}

	async function handleSelectNote(noteId: string) {
		if (pendingSaveNoteId && pendingSaveNoteId !== noteId) {
			void flushPendingSave();
		}
		newlyCreatedNoteId = null;
		selectedNoteId = noteId;
		const target = notes.find((n) => n.id === noteId);
		if (target && !target.deletedAt && target.folderId) {
			activeFolderId = target.folderId;
			expandedIds = addFolderAncestors(expandedIds, folders, target.folderId);
		}
		mobileSidebarOpen = false;

		if (target && target.contentLoaded === false) {
			loadingNoteId = noteId;
			try {
				await ensureNoteContentLoaded(noteId, true);
			} finally {
				if (loadingNoteId === noteId) {
					loadingNoteId = null;
				}
			}
		}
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
		newlyCreatedNoteId = created.id;
		notes = [created, ...notes];
		selectedNoteId = created.id;
		activeFolderId = created.folderId;
		expandedIds = addFolderAncestors(expandedIds, folders, created.folderId);
		editorMode = 'edit';
		mobileSidebarOpen = false;
		await tick();
		markdownEditorRef?.focusTitle();
	}

	function handleTitleChange(title: string) {
		if (!selectedNote || selectedNote.deletedAt || selectedNote.contentLoaded === false) return;
		selectedNote.title = title;
		scheduleSave(selectedNote.id);
	}

	function handleContentChange(content: string) {
		if (!selectedNote || selectedNote.deletedAt || selectedNote.contentLoaded === false) return;
		selectedNote.content = content;
		scheduleSave(selectedNote.id);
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
		{activeFolderId}
		{selectedNoteId}
		{expandedIds}
		{themePreference}
		{accentPreference}
		{activeAccent}
		{vimEnabled}
		fullWidth={opts.fullWidth}
		safeArea={opts.safeArea}
		onClose={opts.onClose}
		onOpenSearch={openSearchModal}
		onToggleExpand={handleToggleExpand}
		onSelectNote={handleSelectNote}
		onPrefetchNote={handlePrefetchNote}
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
		onChangeAccent={applyAccent}
		onToggleVim={handleToggleVim}
	/>
{/snippet}

<svelte:head>
	<title>
		{selectedNote?.title.trim() ? `${selectedNote.title.trim()} — Magpie Notes` : 'Magpie Notes'}
	</title>
</svelte:head>

<div class="relative flex h-dvh w-screen overflow-hidden bg-[var(--notes-editor)] text-[var(--notes-text)]">
	<!-- Single Mounted Sidebar Instance (Docked Desktop, Hover-Peek Desktop, or Mobile Drawer) -->
	{#if isDesktop}
		{#if sidebarOpen}
			<div
				transition:fly={{ x: -24, duration: 180, easing: cubicOut }}
				class="hidden h-full w-72 shrink-0 overflow-hidden md:block lg:w-80"
			>
				{@render sidebarView({})}
			</div>
		{:else}
			<!-- Invisible left-edge hover trigger when sidebar is closed -->
			<div
				onmouseenter={openSidebarPeek}
				class="fixed top-0 bottom-0 left-0 z-30 hidden w-4 md:block"
				aria-hidden="true"
			></div>

			{#if sidebarPeek}
				<!-- Floating hover-to-peek sidebar -->
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					bind:this={peekContainerEl}
					transition:fly={{ x: -24, duration: 180, easing: cubicOut }}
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
					class="fixed top-[calc(0.5rem+env(safe-area-inset-top))] bottom-[calc(0.5rem+env(safe-area-inset-bottom))] left-[calc(0.5rem+env(safe-area-inset-left))] z-40 hidden overflow-hidden rounded-2xl border border-[var(--notes-border)] bg-[var(--notes-sidebar)] shadow-2xl shadow-black/15 md:block dark:shadow-black/50"
				>
					{@render sidebarView({ safeArea: false })}
				</div>
			{/if}
		{/if}
	{:else if mobileSidebarOpen}
		<!-- Mobile Full-Screen Sidebar View (slides in from left and glides back left on close) -->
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
			noteLoading={isSelectedNoteLoading}
			noteLoadError={isSelectedNoteLoadError}
			{folders}
			mode={editorMode}
			{saveState}
			{sidebarOpen}
			{vimEnabled}
			autoFocusEditor={selectedNote?.id !== newlyCreatedNoteId}
			onToggleSidebar={toggleDesktopSidebar}
			onOpenMobileSidebar={() => (mobileSidebarOpen = true)}
			onModeChange={handleModeChange}
			onTitleChange={handleTitleChange}
			onContentChange={handleContentChange}
			onRetryLoad={handleRetryLoadNote}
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
