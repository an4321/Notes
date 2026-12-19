import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	server: {
		watch: {
			ignored: ['**/*.db', '**/*.db-wal', '**/*.db-shm', '**/*.db-journal', '**/.wrangler/**']
		}
	},
	environments: {
		ssr: {
			optimizeDeps: {
				// Prevent Vite's Cloudflare SSR optimizer from duplicating @sveltejs/kit's
				// Redirect/HttpError classes in dev mode (which breaks `instanceof Redirect`).
				exclude: ['@sveltejs/kit']
			}
		}
	},
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter()
		})
	]
});
