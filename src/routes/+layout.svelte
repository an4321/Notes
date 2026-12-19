<script lang="ts">
	import './layout.css';
	import type { LayoutProps } from './$types';
	import PwaSplash from '#lib/components/PwaSplash.svelte';

	let { children }: LayoutProps = $props();
</script>

<PwaSplash />
{@render children()}
