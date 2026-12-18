import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { deleteUserFolder, updateUserFolder } from '#lib/server/notes.ts';

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) error(401, 'Unauthorized');

	let body: { name?: unknown; parentId?: unknown };
	try {
		body = await request.json();
	} catch {
		error(400, 'Invalid JSON body');
	}

	const input: { name?: string; parentId?: string | null } = {};
	if (body.name !== undefined) {
		if (typeof body.name !== 'string') error(400, 'Invalid folder name');
		input.name = body.name;
	}
	if (body.parentId !== undefined) {
		if (body.parentId !== null && typeof body.parentId !== 'string') {
			error(400, 'Invalid parentId');
		}
		input.parentId = body.parentId;
	}

	try {
		const updated = await updateUserFolder(locals.user.id, params.id, input);
		if (!updated) error(404, 'Folder not found');
		return json({ folder: updated });
	} catch (err) {
		if (err && typeof err === 'object' && 'status' in err) throw err;
		error(400, err instanceof Error ? err.message : 'Failed to update folder');
	}
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) error(401, 'Unauthorized');

	try {
		const result = await deleteUserFolder(locals.user.id, params.id);
		if (!result) error(404, 'Folder not found');
		return json(result);
	} catch (err) {
		if (err && typeof err === 'object' && 'status' in err) throw err;
		error(400, err instanceof Error ? err.message : 'Failed to delete folder');
	}
};
