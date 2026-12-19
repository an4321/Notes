import {
	ORIGIN,
	BETTER_AUTH_SECRET,
	GITHUB_CLIENT_ID,
	GITHUB_CLIENT_SECRET
} from '$app/env/private';
import { dev } from '$app/env';

import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { getRequestEvent } from '$app/server';
import { getDb } from '#lib/server/db/index.ts';

export function isGithubAuthEnabled(): boolean {
	return Boolean(GITHUB_CLIENT_ID && GITHUB_CLIENT_SECRET);
}

function getTrustedOrigins(baseURL: string): string[] {
	const isLocalOrigin = !baseURL || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(baseURL);
	return dev || isLocalOrigin
		? Array.from(
				new Set([baseURL, 'http://localhost:5173', 'http://localhost:4173'].filter(Boolean))
			)
		: [baseURL];
}

// Web Crypto PBKDF2-SHA256 password hashing (native C++ on Cloudflare Workers: ~1-2ms CPU,
// staying safely inside the 10ms Free-tier CPU budget unlike JS scrypt).
const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const HASH_BITS = 256;

function bytesToHex(bytes: Uint8Array): string {
	let out = '';
	for (let i = 0; i < bytes.length; i++) {
		out += bytes[i].toString(16).padStart(2, '0');
	}
	return out;
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
	if (hex.length % 2 !== 0) return null;
	const bytes = new Uint8Array(new ArrayBuffer(hex.length / 2));
	for (let i = 0; i < bytes.length; i++) {
		const parsed = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
		if (Number.isNaN(parsed)) return null;
		bytes[i] = parsed;
	}
	return bytes;
}

async function derivePbkdf2(
	password: string,
	salt: Uint8Array<ArrayBuffer>,
	iterations: number
): Promise<Uint8Array> {
	const keyMaterial = await crypto.subtle.importKey(
		'raw',
		new TextEncoder().encode(password),
		'PBKDF2',
		false,
		['deriveBits']
	);
	const bits = await crypto.subtle.deriveBits(
		{ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
		keyMaterial,
		HASH_BITS
	);
	return new Uint8Array(bits);
}

async function hashPassword(password: string): Promise<string> {
	const salt = new Uint8Array(new ArrayBuffer(SALT_BYTES));
	crypto.getRandomValues(salt);
	const derived = await derivePbkdf2(password, salt, PBKDF2_ITERATIONS);
	return `pbkdf2:${PBKDF2_ITERATIONS}:${bytesToHex(salt)}:${bytesToHex(derived)}`;
}

async function verifyPassword({ hash, password }: { hash: string; password: string }): Promise<boolean> {
	const parts = hash.split(':');
	if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
	const iterations = Number(parts[1]);
	if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 100_000) return false;
	const salt = hexToBytes(parts[2]);
	const expected = hexToBytes(parts[3]);
	if (!salt || !expected) return false;

	const actual = await derivePbkdf2(password, salt, iterations);
	if (actual.length !== expected.length) return false;

	let diff = 0;
	for (let i = 0; i < actual.length; i++) {
		diff |= actual[i] ^ expected[i];
	}
	return diff === 0;
}

export function createAuth(requestOrigin?: string, d1?: D1Database) {
	if (!BETTER_AUTH_SECRET) {
		throw new Error(
			'BETTER_AUTH_SECRET is not set. Set it via `pnpm exec wrangler secret put BETTER_AUTH_SECRET` (or in `.env` locally).'
		);
	}
	const baseURL = ORIGIN || requestOrigin || 'http://localhost:5173';

	return betterAuth({
		baseURL,
		trustedOrigins: getTrustedOrigins(baseURL),
		secret: BETTER_AUTH_SECRET,
		database: drizzleAdapter(getDb(d1), { provider: 'sqlite', transaction: false }),
		session: {
			cookieCache: {
				enabled: true,
				maxAge: 5 * 60
			}
		},
		advanced: {
			ipAddress: {
				ipAddressHeaders: ['cf-connecting-ip', 'x-forwarded-for']
			}
		},
		emailAndPassword: {
			enabled: true,
			password: {
				hash: hashPassword,
				verify: verifyPassword
			}
		},
		...(isGithubAuthEnabled()
			? {
					socialProviders: {
						github: {
							clientId: GITHUB_CLIENT_ID,
							clientSecret: GITHUB_CLIENT_SECRET
						}
					}
				}
			: {}),
		plugins: [
			sveltekitCookies(getRequestEvent) // make sure this is the last plugin in the array
		]
	});
}

export type AppAuth = ReturnType<typeof createAuth>;
