<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';

	interface Props extends SVGAttributes<SVGSVGElement> {
		class?: string;
		strokeWidth?: number;
	}

	let { class: className = 'h-5 w-5', strokeWidth = 2.1, ...rest }: Props = $props();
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
	<path d="M5 5v14" />
	<path d="M15 5v14" />
	<path d="M5 12h10" />
	<path d="M19 14c0-1.1.9-2 2-2s2 .9 2 2c0 .8-.5 1.4-1.2 1.9L19 19h4" />
</svg>
