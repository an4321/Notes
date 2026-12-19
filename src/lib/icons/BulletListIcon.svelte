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
	<circle cx="4.5" cy="6.5" r="1.3" fill="currentColor" stroke="none" />
	<circle cx="4.5" cy="12" r="1.3" fill="currentColor" stroke="none" />
	<circle cx="4.5" cy="17.5" r="1.3" fill="currentColor" stroke="none" />
	<path d="M9 6.5h11" />
	<path d="M9 12h11" />
	<path d="M9 17.5h11" />
</svg>
