import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	permanentlyDeleteUserNote,
	softDeleteUserNote,
	updateUserNote
} from '#lib/server/notes.ts';

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) error(401, 'Unauthorized');

	let body: {
		title?: unknown;
		content?: unknown;
		folderId?: unknown;
		isPinned?: unknown;
	};
	try {
		body = await request.json();
	} catch {
		error(400, 'Invalid JSON body');
	}

	const input: {
		title?: string;
		content?: string;
		folderId?: string | null;
		isPinned?: boolean;
	} = {};

	if (body.title !== undefined) {
		if (typeof body.title !== 'string') error(400, 'Invalid title');
		input.title = body.title;
	}
	if (body.content !== undefined) {
		if (typeof body.content !== 'string') error(400, 'Invalid content');
		input.content = body.content;
	}
	if (body.isPinned !== undefined) {
		if (typeof body.isPinned !== 'boolean') error(400, 'Invalid isPinned');
		input.isPinned = body.isPinned;
	}
	if (body.folderId !== undefined) {
		if (body.folderId !== null && typeof body.folderId !== 'string') {
			error(400, 'Invalid folderId');
		}
		input.folderId = body.folderId;
	}

	try {
		const updated = await updateUserNote(locals.user.id, params.id, input);
		if (!updated) error(404, 'Note not found');
		return json({ note: updated });
	} catch (err) {
		if (err && typeof err === 'object' && 'status' in err) throw err;
		error(400, err instanceof Error ? err.message : 'Failed to update note');
	}
};

export const DELETE: RequestHandler = async ({ locals, params, url }) => {
	if (!locals.user) error(401, 'Unauthorized');

	const permanent = url.searchParams.get('permanent') === 'true';

	if (permanent) {
		const ok = await permanentlyDeleteUserNote(locals.user.id, params.id);
		if (!ok) error(404, 'Note not found');
		return json({ deleted: true, id: params.id });
	}

	const updated = await softDeleteUserNote(locals.user.id, params.id);
	if (!updated) error(404, 'Note not found');
	return json({ note: updated });
};
