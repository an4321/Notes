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

{#if solid}
	<svg class={className} viewBox="0 0 24 24" fill="currentColor" {...rest}>
		<path
			d="M16 3a1 1 0 0 1 .894.553l1.447 2.894A2 2 0 0 1 18.5 7.34V10l2.293 2.293A1 1 0 0 1 20.086 14H13v6a1 1 0 1 1-2 0v-6H3.914a1 1 0 0 1-.707-1.707L5.5 10V7.34a2 2 0 0 1 .159-.893l1.447-2.894A1 1 0 0 1 8 3h8Z"
		/>
	</svg>
{:else}
	<svg
		class={className}
		viewBox="0 0 24 24"
		fill={filled ? 'currentColor' : 'none'}
		stroke="currentColor"
		stroke-width={strokeWidth}
		stroke-linecap="round"
		stroke-linejoin="round"
		{...rest}
	>
		<path
			d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"
		/>
	</svg>
{/if}
