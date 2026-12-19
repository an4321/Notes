/// <reference lib="webworker" />

import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { self } from '$app/service-worker';

const CACHE_NAME = `magpie-cache-${version}`;
const OFFLINE_URL = '/offline.html';

const PRECACHE_ASSETS = [
	...immutable.map((entry) => entry.path),
	...assets
		.map((entry) => entry.path)
		.filter((path) => !path.startsWith('/splash/'))
];

const PRECACHE_SET = new Set<string>(PRECACHE_ASSETS);

self.addEventListener('install', (event) => {
	event.waitUntil(
		(async () => {
			const cache = await caches.open(CACHE_NAME);
			await Promise.allSettled(PRECACHE_ASSETS.map((url) => cache.add(url)));
			await self.skipWaiting();
		})()
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			const keys = await caches.keys();
			await Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)));
			await self.clients.claim();
		})()
	);
});

self.addEventListener('fetch', (event) => {
	const { request } = event;
	if (request.method !== 'GET') return;

	const url = new URL(request.url);
	if (url.origin !== self.location.origin) return;
	if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

	// Never cache auth or API requests
	if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/login')) return;

	// Cache-first for immutable build chunks and static assets
	if (PRECACHE_SET.has(url.pathname) || url.pathname.startsWith('/icons/') || url.pathname.startsWith('/splash/')) {
		event.respondWith(
			(async () => {
				const cache = await caches.open(CACHE_NAME);
				const cached = await cache.match(request);
				if (cached) return cached;

				const response = await fetch(request);
				if (response.ok && response.type === 'basic') {
					await cache.put(request, response.clone());
				}
				return response;
			})()
		);
		return;
	}

	// Network-first for HTML navigations with offline fallback page
	if (request.mode === 'navigate') {
		event.respondWith(
			(async () => {
				try {
					return await fetch(request);
				} catch {
					const cache = await caches.open(CACHE_NAME);
					const offline = await cache.match(OFFLINE_URL);
					if (offline) return offline;
					return new Response('You are offline.', {
						status: 503,
						headers: { 'Content-Type': 'text/plain; charset=utf-8' }
					});
				}
			})()
		);
	}
});
