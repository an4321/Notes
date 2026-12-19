import { drizzle } from 'drizzle-orm/libsql';
import { createClient } from '@libsql/client';
import * as schema from './schema';
import { DATABASE_URL } from '$app/env/private';

if (!DATABASE_URL) throw new Error('DATABASE_URL is not set');

const client = createClient({ url: DATABASE_URL });

if (DATABASE_URL.startsWith('file:')) {
	void (async () => {
		try {
			await client.execute('PRAGMA foreign_keys = ON');
			await client.execute('PRAGMA journal_mode = WAL');
			await client.execute('PRAGMA synchronous = NORMAL');
			await client.execute('PRAGMA busy_timeout = 5000');
		} catch {
			// Ignore pragma failures on read-only or restricted environments
		}
	})();
}

export const db = drizzle(client, { schema });
