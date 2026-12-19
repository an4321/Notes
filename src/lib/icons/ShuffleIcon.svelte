<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';

	interface Props extends SVGAttributes<SVGSVGElement> {
		class?: string;
		strokeWidth?: number;
	}

	let { class: className = 'h-3.5 w-3.5', strokeWidth = 2.2, ...rest }: Props = $props();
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
	<path d="M16 3h5v5" />
	<path d="M4 20 21 3" />
	<path d="M21 16v5h-5" />
	<path d="m15 15 6 6" />
	<path d="M4 4l5 5" />
</svg>
