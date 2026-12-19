<script lang="ts">
	import type { FormatAction } from '#lib/markdown.ts';
	import BoldIcon from './BoldIcon.svelte';
	import BulletListIcon from './BulletListIcon.svelte';
	import ChecklistIcon from './ChecklistIcon.svelte';
	import CodeBlockIcon from './CodeBlockIcon.svelte';
	import CodeIcon from './CodeIcon.svelte';
	import DividerIcon from './DividerIcon.svelte';
	import HeadingIcon from './HeadingIcon.svelte';
	import ItalicIcon from './ItalicIcon.svelte';
	import LinkIcon from './LinkIcon.svelte';
	import NumberedListIcon from './NumberedListIcon.svelte';
	import QuoteIcon from './QuoteIcon.svelte';
	import StrikethroughIcon from './StrikethroughIcon.svelte';
	import TableIcon from './TableIcon.svelte';

	interface Props {
		action: FormatAction;
		class?: string;
	}

	let { action, class: className = 'h-5 w-5' }: Props = $props();
</script>

{#if action === 'heading'}
	<HeadingIcon class={className} />
{:else if action === 'bold'}
	<BoldIcon class={className} />
{:else if action === 'italic'}
	<ItalicIcon class={className} />
{:else if action === 'strike'}
	<StrikethroughIcon class={className} />
{:else if action === 'checklist'}
	<ChecklistIcon class={className} />
{:else if action === 'bullet'}
	<BulletListIcon class={className} />
{:else if action === 'number'}
	<NumberedListIcon class={className} />
{:else if action === 'quote'}
	<QuoteIcon class={className} />
{:else if action === 'code'}
	<CodeIcon class={className} />
{:else if action === 'codeblock'}
	<CodeBlockIcon class={className} />
{:else if action === 'link'}
	<LinkIcon class={className} />
{:else if action === 'table'}
	<TableIcon class={className} />
{:else if action === 'hr'}
	<DividerIcon class={className} />
{/if}
