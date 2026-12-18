import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createUserFolder, listUserWorkspace } from '#lib/server/notes.ts';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) error(401, 'Unauthorized');
	const { folders } = await listUserWorkspace(locals.user.id);
	return json({ folders });
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) error(401, 'Unauthorized');

	let body: { name?: unknown; parentId?: unknown };
	try {
		body = await request.json();
	} catch {
		error(400, 'Invalid JSON body');
	}

	if (typeof body.name !== 'string' || !body.name.trim()) {
		error(400, 'Folder name is required');
	}

	const parentId =
		typeof body.parentId === 'string' && body.parentId.length > 0 ? body.parentId : null;

	try {
		const created = await createUserFolder(locals.user.id, {
			name: body.name,
			parentId
		});
		return json({ folder: created }, { status: 201 });
	} catch (err) {
		error(400, err instanceof Error ? err.message : 'Failed to create folder');
	}
};
