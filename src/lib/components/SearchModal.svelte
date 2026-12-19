<script lang="ts">
	import { tick } from 'svelte';
	import { fade, scale } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import type { FolderDTO, NoteDTO } from '#lib/types.ts';
	import { formatShortDate } from '#lib/dates.ts';
	import { stripMarkdown } from '#lib/markdown.ts';
	import { searchNotesApi } from '#lib/workspaceApi.ts';
	import { CloseIcon, FileTextIcon, FolderIcon, PinIcon, SearchIcon } from '#lib/icons/index.ts';

	interface Props {
		open: boolean;
		notes: NoteDTO[];
		folders: FolderDTO[];
		selectedNoteId: string | null;
		onClose: () => void;
		onSelectNote: (noteId: string) => void;
	}

	let { open, notes, folders, selectedNoteId, onClose, onSelectNote }: Props = $props();

	let query = $state('');
	let activeIndex = $state(0);
	let inputEl: HTMLInputElement | undefined = $state();
	let listEl: HTMLDivElement | undefined = $state();
	let remoteMatchIds = $state<Set<string>>(new Set());

	let defaultFolderId = $derived(folders.find((f) => f.isDefault)?.id ?? null);

	// Full hierarchical folder path (e.g., "Work / Projects")
	let folderPathById = $derived.by(() => {
		const byId = new Map(folders.map((f) => [f.id, f]));
		const paths = new Map<string, string>();
		for (const f of folders) {
			const parts: string[] = [];
			const seen = new Set<string>();
			let curr: FolderDTO | undefined = f;
			while (curr && !seen.has(curr.id)) {
				seen.add(curr.id);
				parts.unshift(curr.name);
				curr = curr.parentId ? byId.get(curr.parentId) : undefined;
			}
			paths.set(f.id, parts.join(' / '));
		}
		return paths;
	});

	function getFolderPath(note: NoteDTO): string {
		const id = note.folderId && folderPathById.has(note.folderId) ? note.folderId : defaultFolderId;
		if (id && folderPathById.has(id)) return folderPathById.get(id)!;
		return 'Notes';
	}

	function getNoteSnippet(note: NoteDTO): string {
		if (note.snippet !== undefined) return note.snippet;
		return stripMarkdown(note.content.slice(0, 360));
	}

	// Query server-side search for unloaded note bodies while keeping local matching instant
	$effect(() => {
		const isOpen = open;
		const q = query.trim();
		if (!isOpen || !q) {
			remoteMatchIds = new Set();
			return;
		}

		const controller = new AbortController();
		const timer = setTimeout(async () => {
			try {
				const matched = await searchNotesApi(q, controller.signal);
				if (matched && !controller.signal.aborted) {
					remoteMatchIds = new Set(matched.map((n) => n.id));
				}
			} catch {
				// Ignore aborted/network errors; local results still display
			}
		}, 120);

		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	});

	let results = $derived.by(() => {
		const q = query.trim().toLowerCase();

		if (!q) {
			return [...notes]
				.sort((a, b) => {
					if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
					return b.updatedAt - a.updatedAt;
				})
				.map((note) => ({
					note,
					folderPath: getFolderPath(note),
					snippet: getNoteSnippet(note)
				}));
		}

		const scored: Array<{ note: NoteDTO; folderPath: string; score: number }> = [];
		for (const note of notes) {
			const folderPath = getFolderPath(note);
			const title = note.title.toLowerCase();
			let score = 0;
			if (title.startsWith(q)) score = 4;
			else if (title.includes(q)) score = 3;
			else if (folderPath.toLowerCase().includes(q)) score = 2;
			else if (
				(note.contentLoaded !== false && note.content.toLowerCase().includes(q)) ||
				(note.snippet && note.snippet.toLowerCase().includes(q)) ||
				remoteMatchIds.has(note.id)
			) {
				score = 1;
			}
			if (score > 0) {
				scored.push({ note, folderPath, score });
			}
		}

		scored.sort((a, b) => {
			if (b.score !== a.score) return b.score - a.score;
			if (a.note.isPinned !== b.note.isPinned) return a.note.isPinned ? -1 : 1;
			return b.note.updatedAt - a.note.updatedAt;
		});

		return scored.map((entry) => ({
			note: entry.note,
			folderPath: entry.folderPath,
			snippet: getNoteSnippet(entry.note)
		}));
	});

	$effect(() => {
		if (open) {
			query = '';
			activeIndex = 0;
			remoteMatchIds = new Set();
			void tick().then(() => {
				inputEl?.focus();
				inputEl?.select();
			});
		}
	});

	$effect(() => {
		if (activeIndex >= results.length) {
			activeIndex = Math.max(0, results.length - 1);
		}
	});

	function scrollActiveIntoView(index: number) {
		queueMicrotask(() => {
			const el = listEl?.querySelector<HTMLElement>(`[data-search-index="${index}"]`);
			el?.scrollIntoView({ block: 'nearest' });
		});
	}

	function selectItem(noteId: string) {
		onSelectNote(noteId);
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.preventDefault();
			onClose();
			return;
		}
		if (e.key === 'ArrowDown' || (e.ctrlKey && e.key.toLowerCase() === 'n')) {
			e.preventDefault();
			if (results.length > 0) {
				activeIndex = (activeIndex + 1) % results.length;
				scrollActiveIntoView(activeIndex);
			}
			return;
		}
		if (e.key === 'ArrowUp' || (e.ctrlKey && e.key.toLowerCase() === 'p')) {
			e.preventDefault();
			if (results.length > 0) {
				activeIndex = (activeIndex - 1 + results.length) % results.length;
				scrollActiveIntoView(activeIndex);
			}
			return;
		}
		if (e.key === 'Enter') {
			e.preventDefault();
			const target = results[activeIndex];
			if (target) {
				selectItem(target.note.id);
			}
		}
	}
</script>

{#if open}
	<div
		transition:fade={{ duration: 140 }}
		class="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[max(12vh,calc(1rem+env(safe-area-inset-top)))] sm:pt-[max(15vh,calc(1.5rem+env(safe-area-inset-top)))]"
		role="dialog"
		aria-modal="true"
		aria-label="Search notes"
		tabindex="-1"
		onkeydown={handleKeydown}
	>
		<!-- Backdrop -->
		<button
			type="button"
			onclick={onClose}
			aria-label="Close search"
			tabindex="-1"
			class="fixed inset-0 bg-black/40 backdrop-blur-[2px]"
		></button>

		<!-- Centered Command Palette -->
		<div
			transition:scale={{ start: 0.96, duration: 160, easing: cubicOut }}
			class="relative z-10 flex w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--notes-border)] bg-[var(--notes-editor)] shadow-2xl shadow-black/20 dark:shadow-black/60"
		>
			<!-- Search Input Row -->
			<div class="flex items-center gap-2.5 border-b border-[var(--notes-border-subtle)] px-4 py-3.5">
				<SearchIcon class="h-4.5 w-4.5 shrink-0 text-[var(--notes-text-muted)]" />
				<input
					bind:this={inputEl}
					type="text"
					bind:value={query}
					oninput={() => (activeIndex = 0)}
					placeholder="Search notes by title, content, or folder…"
					aria-label="Search notes"
					class="min-w-0 flex-1 bg-transparent text-base text-[var(--notes-text)] placeholder-[var(--notes-text-muted)] outline-none"
				/>
				{#if query}
					<button
						type="button"
						onclick={() => {
							query = '';
							activeIndex = 0;
							inputEl?.focus();
						}}
						aria-label="Clear search"
						class="rounded-md p-1 text-[var(--notes-text-muted)] transition hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)]"
					>
						<CloseIcon class="h-4 w-4" />
					</button>
				{/if}
				<kbd
					class="hidden rounded-md border border-[var(--notes-border)] bg-[var(--notes-surface)] px-1.5 py-0.5 font-sans text-[11px] font-medium text-[var(--notes-text-muted)] sm:inline-block"
				>
					ESC
				</kbd>
			</div>

			<!-- Notes List -->
			<div bind:this={listEl} class="max-h-[min(56vh,420px)] overflow-y-auto p-2" role="listbox">
				<div
					class="flex items-center justify-between px-2.5 pt-1 pb-1.5 text-xs font-semibold tracking-wider text-[var(--notes-text-muted)] uppercase"
				>
					<span>{query.trim() ? 'Results' : 'Notes'}</span>
					<span class="tabular-nums">{results.length}</span>
				</div>

				{#if results.length === 0}
					<div class="px-4 py-10 text-center text-[15px] text-[var(--notes-text-muted)]">
						No matching notes found
					</div>
				{:else}
					<div class="space-y-0.5">
						{#each results as item, index (item.note.id)}
							{@const isActive = index === activeIndex}
							{@const isCurrent = selectedNoteId === item.note.id}
							<button
								type="button"
								role="option"
								aria-selected={isActive}
								data-search-index={index}
								onmouseenter={() => (activeIndex = index)}
								onclick={() => selectItem(item.note.id)}
								class="flex w-full flex-col gap-1 rounded-xl px-3 py-2.5 text-left transition-colors {isActive
									? 'bg-[var(--notes-accent-selected)]/70 dark:bg-[var(--notes-accent-selected)]'
									: 'hover:bg-[var(--notes-hover)]'}"
							>
								<div class="flex items-center justify-between gap-2.5">
									<div class="flex min-w-0 flex-1 items-center gap-2">
										{#if item.note.isPinned}
											<PinIcon class="h-4 w-4 shrink-0 text-[var(--notes-accent)]" solid={true} />
										{:else}
											<FileTextIcon class="h-4 w-4 shrink-0 text-[var(--notes-text-muted)]" />
										{/if}
										<span class="truncate text-[15px] font-medium text-[var(--notes-text)]">
											{item.note.title.trim() || 'New Note'}
										</span>
										{#if isCurrent}
											<span
												class="shrink-0 rounded-full bg-[var(--notes-accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--notes-accent)]"
											>
												Open
											</span>
										{/if}
									</div>

									<!-- Clear Folder Badge -->
									<span
										class="inline-flex max-w-[45%] shrink-0 items-center gap-1.5 rounded-md border border-[var(--notes-border)] bg-[var(--notes-surface)]/90 px-2 py-0.5 text-xs font-medium text-[var(--notes-text-secondary)]"
										title={item.folderPath}
									>
										<FolderIcon class="h-3.5 w-3.5 shrink-0 text-[var(--notes-accent)]" strokeWidth={2} />
										<span class="truncate">{item.folderPath}</span>
									</span>
								</div>

								<div class="flex items-center justify-between gap-3 pl-6">
									<span class="min-w-0 flex-1 truncate text-[13px] text-[var(--notes-text-muted)]">
										{item.snippet || 'No additional text'}
									</span>
									<span class="shrink-0 text-xs tabular-nums text-[var(--notes-text-muted)]">
										{formatShortDate(item.note.updatedAt)}
									</span>
								</div>
							</button>
						{/each}
					</div>
				{/if}
			</div>

			<!-- Minimal Footer Hints -->
			<div
				class="hidden items-center justify-between border-t border-[var(--notes-border-subtle)] bg-[var(--notes-surface)]/50 px-4 py-2 text-xs text-[var(--notes-text-muted)] sm:flex"
			>
				<div class="flex items-center gap-3">
					<span><kbd class="font-sans font-medium text-[var(--notes-text-secondary)]">↑↓</kbd> Navigate</span>
					<span><kbd class="font-sans font-medium text-[var(--notes-text-secondary)]">↵</kbd> Open</span>
					<span><kbd class="font-sans font-medium text-[var(--notes-text-secondary)]">Esc</kbd> Close</span>
				</div>
				<span>⌘K</span>
			</div>
		</div>
	</div>
{/if}
