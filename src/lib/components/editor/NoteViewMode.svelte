<script lang="ts">
	import {
		parseMarkdownBlocks,
		renderSingleBlock,
		toggleTaskLine,
		type ParsedBlock
	} from '#lib/markdown.ts';
	import {
		getIndentMetrics,
		scanFoldableSections,
		type FoldableSection
	} from '#lib/fold.ts';
	import { ChevronRightIcon } from '#lib/icons/index.ts';

	interface RenderedBlock {
		block: ParsedBlock;
		html: string;
		indentLevel: number;
	}

	interface ViewBlockMeta {
		block: ParsedBlock;
		html: string;
		index: number;
		indentLevel: number;
		foldId: string | null;
		foldKind: 'heading' | 'point' | null;
		hasCollapsibleContent: boolean;
		isCollapsed: boolean;
		hidden: boolean;
	}

	interface Props {
		content: string;
		isTrashed: boolean;
		collapsedFoldIds: Set<string>;
		onToggleFold: (foldId: string) => void;
		onContentChange: (content: string) => void;
		onEnterEditAtBlock: (startLine: number) => void;
		onEnterEditAtBottom: () => void;
	}

	let {
		content,
		isTrashed,
		collapsedFoldIds,
		onToggleFold,
		onContentChange,
		onEnterEditAtBlock,
		onEnterEditAtBottom
	}: Props = $props();

	let viewBlocks = $derived<ParsedBlock[]>(parseMarkdownBlocks(content));

	// Precompute rendered HTML per block so collapsing/expanding never re-parses Markdown
	let renderedBlocks = $derived<RenderedBlock[]>(
		viewBlocks.map((block) => ({
			block,
			html: renderSingleBlock(block.raw),
			indentLevel: getIndentMetrics(block.raw).levels
		}))
	);

	let foldableSections = $derived<FoldableSection[]>(
		scanFoldableSections(content.replace(/\r\n/g, '\n').split('\n'))
	);

	let viewBlockMeta = $derived.by((): ViewBlockMeta[] => {
		const sectionsByStartLine = new Map<number, FoldableSection>();
		const hiddenRanges: Array<{ fromLine: number; toLine: number }> = [];
		let hiddenUntilLine = -1;

		for (const sec of foldableSections) {
			sectionsByStartLine.set(sec.startLine, sec);
			if (sec.startLine <= hiddenUntilLine) continue;
			if (sec.hasContent && collapsedFoldIds.has(sec.foldId)) {
				hiddenRanges.push({ fromLine: sec.startLine + 1, toLine: sec.endLine });
				hiddenUntilLine = sec.endLine;
			}
		}

		const isLineHidden = (line: number): boolean => {
			for (const r of hiddenRanges) {
				if (line >= r.fromLine && line <= r.toLine) return true;
			}
			return false;
		};

		return renderedBlocks.map(({ block, html, indentLevel }, index) => {
			const hidden = isLineHidden(block.startLine);
			const sec = sectionsByStartLine.get(block.startLine) ?? null;
			const hasCollapsibleContent = Boolean(sec?.hasContent);
			const foldId = sec?.foldId ?? null;
			const foldKind = sec?.kind ?? null;
			const isCollapsed = Boolean(foldId && hasCollapsibleContent && collapsedFoldIds.has(foldId));

			return {
				block,
				html,
				index,
				indentLevel,
				foldId,
				foldKind,
				hasCollapsibleContent,
				isCollapsed,
				hidden
			};
		});
	});

	function toggleViewTask(startLine: number) {
		if (isTrashed) return;
		onContentChange(toggleTaskLine(content, startLine));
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

	function handleBlockClick(e: MouseEvent, startLine: number) {
		if (isTrashed) return;
		const target = e.target;
		if (target instanceof HTMLInputElement && target.type === 'checkbox') {
			e.stopPropagation();
			toggleViewTask(startLine);
			return;
		}
		if (target instanceof Element && target.closest('a, button, input')) return;
		if (hasTextSelection()) return;
		e.stopPropagation();
		onEnterEditAtBlock(startLine);
	}

	function handleBottomClick(e: MouseEvent) {
		if (isTrashed) return;
		const target = e.target;
		if (target instanceof Element && target.closest('a, button, input')) return;
		if (hasTextSelection()) return;
		onEnterEditAtBottom();
	}
</script>

<!-- Clean Read/View Mode: clicking any block or blank space below switches into Edit mode -->
<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	onclick={handleBottomClick}
	class="flex flex-1 cursor-text flex-col pb-[calc(7rem+env(safe-area-inset-bottom,0px)+var(--keyboard-offset))]"
	aria-label="Note view mode"
>
	{#if !content.trim()}
		<div class="notes-markdown">
			<p class="italic text-[var(--notes-text-muted)]">Start writing in Markdown…</p>
		</div>
	{:else}
		{#each viewBlockMeta as item (item.index)}
			{#if !item.hidden}
				<div style={getViewBlockMarginStyle(item.index)}>
					{#if item.hasCollapsibleContent && item.foldId !== null}
						<div class="group/foldable relative">
							<button
								type="button"
								onclick={(e) => {
									e.stopPropagation();
									onToggleFold(item.foldId!);
								}}
								aria-expanded={!item.isCollapsed}
								aria-label={item.isCollapsed
									? item.foldKind === 'point'
										? 'Expand point'
										: 'Expand section'
									: item.foldKind === 'point'
										? 'Collapse point'
										: 'Collapse section'}
								class="absolute -left-7 flex h-6 w-6 items-center justify-center rounded-md transition hover:bg-[var(--notes-hover)] {item.foldKind ===
								'point'
									? 'top-[calc((var(--notes-line-height)-1.5rem)/2)]'
									: 'top-1/2 -translate-y-1/2'} {item.isCollapsed
									? 'text-[var(--notes-accent)] opacity-100'
									: 'text-[var(--notes-text-muted)] opacity-55 hover:text-[var(--notes-text)] hover:opacity-100 group-hover/foldable:opacity-100'}"
							>
								<ChevronRightIcon
									class="h-4 w-4 transition-transform duration-150 {item.isCollapsed
										? ''
										: 'rotate-90'}"
									strokeWidth={2.5}
								/>
							</button>
							<!-- svelte-ignore a11y_click_events_have_key_events -->
							<!-- svelte-ignore a11y_no_static_element_interactions -->
							<div
								onclick={(e) => handleBlockClick(e, item.block.startLine)}
								class="notes-markdown live-block-preview"
							>
								{@html item.html}
							</div>
							{#if item.isCollapsed}
								<button
									type="button"
									onclick={(e) => {
										e.stopPropagation();
										onToggleFold(item.foldId!);
									}}
									aria-label="Expand folded content"
									style={item.foldKind === 'point'
										? `margin-left: calc(${item.indentLevel} * var(--magpie-indent-step) + var(--magpie-bullet-width))`
										: undefined}
									class="view-fold-ellipsis"
								>
									···
								</button>
							{/if}
						</div>
					{:else}
						<!-- svelte-ignore a11y_click_events_have_key_events -->
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div
							onclick={(e) => handleBlockClick(e, item.block.startLine)}
							class="notes-markdown live-block-preview {item.block.kind === 'paragraph' &&
							item.indentLevel > 0
								? 'md-indented-block'
								: ''}"
							style={item.block.kind === 'paragraph' && item.indentLevel > 0
								? `--indent-level:${item.indentLevel}`
								: undefined}
						>
							{@html item.html}
						</div>
					{/if}
				</div>
			{/if}
		{/each}
	{/if}

	<!-- Blank space below the note in View mode -->
	<div class="min-h-36 flex-1" aria-hidden="true"></div>
</div>
