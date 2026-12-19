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
	<line x1="19" x2="10" y1="4" y2="4" />
	<line x1="14" x2="5" y1="20" y2="20" />
	<line x1="15" x2="9" y1="4" y2="20" />
</svg>
