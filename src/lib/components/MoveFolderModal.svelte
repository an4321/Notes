<script lang="ts">
	import { fade, scale } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import type { FolderDTO } from '#lib/types.ts';
	import { CheckIcon, CloseIcon, FolderIcon } from '#lib/icons/index.ts';

	interface FlatFolderOption {
		id: string;
		name: string;
		depth: number;
	}

	interface Props {
		open: boolean;
		folder: FolderDTO | null;
		folders: FolderDTO[];
		descendantsByFolder: Map<string, Set<string>>;
		onClose: () => void;
		onSelectParent: (parentId: string | null) => void;
	}

	let { open, folder, folders, descendantsByFolder, onClose, onSelectParent }: Props = $props();

	let blockedIds = $derived.by(() => {
		if (!folder) return new Set<string>();
		return descendantsByFolder.get(folder.id) ?? new Set([folder.id]);
	});

	let folderOptions = $derived.by((): FlatFolderOption[] => {
		const childrenMap = new Map<string | null, FolderDTO[]>();
		const idSet = new Set(folders.map((f) => f.id));
		for (const f of folders) {
			if (f.isDefault) continue;
			if (blockedIds.has(f.id)) continue;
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
</script>

<svelte:window
	onkeydown={(e) => {
		if (open && e.key === 'Escape') {
			onClose();
		}
	}}
/>

{#if open && folder}
	<div
		transition:fade={{ duration: 150 }}
		class="fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center sm:p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="move-folder-modal-title"
		tabindex="-1"
	>
		<button
			type="button"
			onclick={onClose}
			aria-label="Close move folder modal"
			class="fixed inset-0 bg-black/45 backdrop-blur-[2px]"
		></button>
		<div
			transition:scale={{ start: 0.95, duration: 180, easing: cubicOut }}
			class="relative z-10 w-full max-w-sm overflow-hidden rounded-2xl border border-[var(--notes-border)] bg-[var(--notes-editor)] shadow-2xl"
		>
			<div class="flex items-center justify-between border-b border-[var(--notes-border-subtle)] px-4 py-3.5">
				<div class="min-w-0">
					<h3 id="move-folder-modal-title" class="text-base font-semibold text-[var(--notes-text)]">
						Move Folder
					</h3>
					<p class="truncate text-[13px] text-[var(--notes-text-muted)]">
						{folder.name}
					</p>
				</div>
				<button
					type="button"
					onclick={onClose}
					aria-label="Close move folder modal"
					class="rounded-lg p-1.5 text-[var(--notes-text-muted)] transition hover:bg-[var(--notes-hover)] hover:text-[var(--notes-text)]"
				>
					<CloseIcon class="h-4.5 w-4.5" />
				</button>
			</div>

			<div class="max-h-72 overflow-y-auto p-2">
				<!-- Top Level (Root) destination -->
				<button
					type="button"
					onclick={() => onSelectParent(null)}
					class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[15px] transition {folder.parentId ===
					null
						? 'bg-[var(--notes-accent-soft)] font-medium text-[var(--notes-text)]'
						: 'text-[var(--notes-text)] hover:bg-[var(--notes-hover)]'}"
				>
					<FolderIcon class="h-4.5 w-4.5 shrink-0 text-[var(--notes-text-muted)]" />
					<span class="min-w-0 flex-1 truncate">Top Level</span>
					{#if folder.parentId === null}
						<CheckIcon class="h-4.5 w-4.5 shrink-0 text-[var(--notes-accent)]" strokeWidth={2.5} />
					{/if}
				</button>

				{#if folderOptions.length > 0}
					<div class="my-1.5 h-px bg-[var(--notes-border-subtle)]"></div>
				{/if}

				{#each folderOptions as opt (opt.id)}
					{@const isCurrent = folder.parentId === opt.id}
					<button
						type="button"
						onclick={() => onSelectParent(opt.id)}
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
