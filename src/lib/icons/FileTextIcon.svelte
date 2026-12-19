<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';

	interface Props extends SVGAttributes<SVGSVGElement> {
		class?: string;
		strokeWidth?: number;
		lines?: boolean;
	}

	let { class: className = 'h-4 w-4', strokeWidth = 1.8, lines = false, ...rest }: Props = $props();
</script>

<svg
	class={className}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width={strokeWidth}
	stroke-linecap="round"
	stroke-linejoin="round"
	{...rest}
>
	<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
	<polyline points="14 2 14 8 20 8" />
	{#if lines}
		<line x1="8" x2="16" y1="13" y2="13" />
		<line x1="8" x2="13" y1="17" y2="17" />
	{/if}
</svg>
