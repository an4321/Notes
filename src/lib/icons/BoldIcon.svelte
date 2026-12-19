<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';

	interface Props extends SVGAttributes<SVGSVGElement> {
		class?: string;
		strokeWidth?: number;
	}

	let { class: className = 'h-5 w-5', strokeWidth = 2.4, ...rest }: Props = $props();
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
	<path d="M6 4h8a4 4 0 0 1 0 8H6z" />
	<path d="M6 12h9a4 4 0 0 1 0 8H6z" />
</svg>
