import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createUserFolder, listUserFolders } from '#lib/server/notes.ts';

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) error(401, 'Unauthorized');
	const folders = await listUserFolders(locals.user.id);
	return json({ folders });
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) error(401, 'Unauthorized');

	let rawBody: unknown;
	try {
		rawBody = await request.json();
	} catch {
		error(400, 'Invalid JSON body');
	}

	if (!isPlainObject(rawBody)) {
		error(400, 'Invalid JSON body');
	}

	if (typeof rawBody.name !== 'string' || !rawBody.name.trim()) {
		error(400, 'Folder name is required');
	}

	const parentId =
		typeof rawBody.parentId === 'string' && rawBody.parentId.length > 0 ? rawBody.parentId : null;

	try {
		const created = await createUserFolder(locals.user.id, {
			name: rawBody.name,
			parentId
		});
		return json({ folder: created }, { status: 201 });
	} catch (err) {
		error(400, err instanceof Error ? err.message : 'Failed to create folder');
	}
};
