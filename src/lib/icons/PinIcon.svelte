<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';

	interface Props extends SVGAttributes<SVGSVGElement> {
		class?: string;
		strokeWidth?: number;
		filled?: boolean;
		solid?: boolean;
	}

	let {
		class: className = 'h-4 w-4',
		strokeWidth = 1.8,
		filled = false,
		solid = false,
		...rest
	}: Props = $props();
</script>

<svg
	class={className}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width={solid ? 1.9 : strokeWidth}
	stroke-linecap="round"
	stroke-linejoin="round"
	{...rest}
>
	<path d="M14.2 3.7 20.3 9.8" />
	<path
		d="M15 4.5 11 8.5 7.2 9.8 5.5 11.5 12.5 18.5 14.2 16.8 15.5 13 19.5 9Z"
		fill={solid || filled ? 'currentColor' : 'none'}
	/>
	<path d="M9 15 4 20" />
</svg>
