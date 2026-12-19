import { env } from 'cloudflare:workers';
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1';
import * as schema from './schema';

export type AppDatabase = DrizzleD1Database<typeof schema>;

function getD1Binding(): D1Database {
	const d1 = (env as unknown as { DB?: D1Database }).DB;
	if (!d1) {
		throw new Error(
			'Cloudflare D1 binding "DB" is not available. Ensure wrangler.jsonc defines d1_databases with binding "DB".'
		);
	}
	return d1;
}

export function getDb(d1: D1Database = getD1Binding()): AppDatabase {
	return drizzle(d1, { schema });
}
