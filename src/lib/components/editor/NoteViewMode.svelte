<script lang="ts">
	import {
		parseMarkdownBlocks,
		renderSingleBlock,
		toggleTaskLine,
		type ParsedBlock
	} from '#lib/markdown.ts';
	import { ChevronRightIcon } from '#lib/icons/index.ts';

	interface RenderedBlock {
		block: ParsedBlock;
		html: string;
	}

	interface ViewBlockMeta {
		block: ParsedBlock;
		html: string;
		index: number;
		headingLevel: number | null;
		headingIndex: number | null;
		hasCollapsibleContent: boolean;
		isCollapsed: boolean;
		hidden: boolean;
	}

	interface Props {
		content: string;
		isTrashed: boolean;
		collapsedHeadingIndices: Set<number>;
		onToggleHeadingCollapse: (headingIndex: number) => void;
		onContentChange: (content: string) => void;
		onEnterEditAtBlock: (startLine: number) => void;
		onEnterEditAtBottom: () => void;
	}

	let {
		content,
		isTrashed,
		collapsedHeadingIndices,
		onToggleHeadingCollapse,
		onContentChange,
		onEnterEditAtBlock,
		onEnterEditAtBottom
	}: Props = $props();

	let viewBlocks = $derived<ParsedBlock[]>(parseMarkdownBlocks(content));

	// Precompute rendered HTML per block so collapsing/expanding headings never re-parses Markdown
	let renderedBlocks = $derived<RenderedBlock[]>(
		viewBlocks.map((block) => ({
			block,
			html: renderSingleBlock(block.raw)
		}))
	);

	function getHeadingLevel(block: ParsedBlock): number | null {
		if (block.kind !== 'heading') return null;
		const match = block.raw.match(/^(#{1,6})\s+/);
		return match ? match[1].length : null;
	}

	let viewBlockMeta = $derived.by((): ViewBlockMeta[] => {
		const meta: ViewBlockMeta[] = [];
		let collapsedLevel: number | null = null;
		let headingCounter = 0;

		for (let i = 0; i < renderedBlocks.length; i++) {
			const { block, html } = renderedBlocks[i];
			const level = getHeadingLevel(block);
			const hIdx = level !== null ? headingCounter++ : null;

			if (collapsedLevel !== null) {
				if (level !== null && level <= collapsedLevel) {
					collapsedLevel = null;
				} else {
					meta.push({
						block,
						html,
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
				for (let j = i + 1; j < renderedBlocks.length; j++) {
					const nextBlock = renderedBlocks[j].block;
					const nextLevel = getHeadingLevel(nextBlock);
					if (nextLevel !== null && nextLevel <= level) break;
					if (nextBlock.raw.trim().length > 0) {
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
				html,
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
					{#if item.headingLevel !== null}
						<div class="group/heading relative">
							{#if item.hasCollapsibleContent && item.headingIndex !== null}
								<button
									type="button"
									onclick={(e) => {
										e.stopPropagation();
										onToggleHeadingCollapse(item.headingIndex!);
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
								onclick={(e) => handleBlockClick(e, item.block.startLine)}
								class="notes-markdown live-block-preview"
							>
								{@html item.html}
							</div>
						</div>
					{:else}
						<!-- svelte-ignore a11y_click_events_have_key_events -->
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div
							onclick={(e) => handleBlockClick(e, item.block.startLine)}
							class="notes-markdown live-block-preview"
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
