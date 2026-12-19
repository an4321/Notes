<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';

	interface Props extends SVGAttributes<SVGSVGElement> {
		class?: string;
		strokeWidth?: number;
	}

	let { class: className = 'h-5 w-5', strokeWidth = 2, ...rest }: Props = $props();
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
	<path d="M10 6h11" />
	<path d="M10 12h11" />
	<path d="M10 18h11" />
	<path d="M4 6h1v4" />
	<path d="M4 10h2" />
	<path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1" />
</svg>
