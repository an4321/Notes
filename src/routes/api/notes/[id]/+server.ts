import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	getUserNote,
	MAX_NOTE_CONTENT_LENGTH,
	permanentlyDeleteUserNote,
	softDeleteUserNote,
	updateUserNote
} from '#lib/server/notes.ts';

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const GET: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) error(401, 'Unauthorized');
	const found = await getUserNote(locals.user.id, params.id);
	if (!found) error(404, 'Note not found');
	return json({ note: found });
};

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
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

	const input: {
		title?: string;
		content?: string;
		folderId?: string | null;
		isPinned?: boolean;
	} = {};

	if (rawBody.title !== undefined) {
		if (typeof rawBody.title !== 'string') error(400, 'Invalid title');
		input.title = rawBody.title;
	}
	if (rawBody.content !== undefined) {
		if (typeof rawBody.content !== 'string') error(400, 'Invalid content');
		if (rawBody.content.length > MAX_NOTE_CONTENT_LENGTH) {
			error(413, 'Note content exceeds maximum allowed size');
		}
		input.content = rawBody.content;
	}
	if (rawBody.isPinned !== undefined) {
		if (typeof rawBody.isPinned !== 'boolean') error(400, 'Invalid isPinned');
		input.isPinned = rawBody.isPinned;
	}
	if (rawBody.folderId !== undefined) {
		if (rawBody.folderId !== null && typeof rawBody.folderId !== 'string') {
			error(400, 'Invalid folderId');
		}
		input.folderId = rawBody.folderId;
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
