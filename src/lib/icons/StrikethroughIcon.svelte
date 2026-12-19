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
	<path d="M16 4H9.5a3.5 3.5 0 0 0-3.2 4.9" />
	<path d="M14 12a4 4 0 0 1 0 8H6" />
	<line x1="4" x2="20" y1="12" y2="12" />
</svg>
