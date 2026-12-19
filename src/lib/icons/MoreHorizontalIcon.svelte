<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';

	interface Props extends SVGAttributes<SVGSVGElement> {
		class?: string;
	}

	let { class: className = 'h-5 w-5', ...rest }: Props = $props();
</script>

<svg class={className} viewBox="0 0 24 24" fill="currentColor" {...rest}>
	<circle cx="5" cy="12" r="1.8" />
	<circle cx="12" cy="12" r="1.8" />
	<circle cx="19" cy="12" r="1.8" />
</svg>
