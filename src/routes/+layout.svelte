<script lang="ts">
	import { onMount } from 'svelte';
	import './layout.css';
	import type { LayoutProps } from './$types';
	import PwaSplash from '#lib/components/PwaSplash.svelte';

	let { children }: LayoutProps = $props();

	onMount(() => {
		const preventGestureZoom = (e: Event) => {
			e.preventDefault();
		};
		document.addEventListener('gesturestart', preventGestureZoom, { passive: false });
		document.addEventListener('gesturechange', preventGestureZoom, { passive: false });

		const vv = window.visualViewport;
		const updateViewport = () => {
			if (!vv) return;
			const layoutHeight = window.innerHeight;
			const obscuredHeight = Math.max(0, Math.round(layoutHeight - vv.height));
			const keyboardOpen = obscuredHeight > 100;
			const bottomOffset = keyboardOpen
				? Math.max(0, Math.round(layoutHeight - vv.height - vv.offsetTop))
				: 0;

			const rootStyle = document.documentElement.style;
			rootStyle.setProperty('--keyboard-offset', `${bottomOffset}px`);
			if (keyboardOpen) {
				rootStyle.setProperty('--mobile-bar-bottom', `${bottomOffset + 8}px`);
			} else {
				rootStyle.removeProperty('--mobile-bar-bottom');
			}
		};

		if (vv) {
			updateViewport();
			vv.addEventListener('resize', updateViewport);
			vv.addEventListener('scroll', updateViewport);
			window.addEventListener('orientationchange', updateViewport);
		}

		return () => {
			document.removeEventListener('gesturestart', preventGestureZoom);
			document.removeEventListener('gesturechange', preventGestureZoom);
			if (vv) {
				vv.removeEventListener('resize', updateViewport);
				vv.removeEventListener('scroll', updateViewport);
				window.removeEventListener('orientationchange', updateViewport);
			}
		};
	});
</script>

<PwaSplash />
{@render children()}
