import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	createUserNote,
	listUserNotes,
	MAX_NOTE_CONTENT_LENGTH,
	searchUserNotes
} from '#lib/server/notes.ts';

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) error(401, 'Unauthorized');
	const query = url.searchParams.get('q');
	if (query !== null) {
		const notes = await searchUserNotes(locals.user.id, query);
		return json({ notes });
	}
	const notes = await listUserNotes(locals.user.id);
	return json({ notes });
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) error(401, 'Unauthorized');

	let body: Record<string, unknown> = {};
	try {
		const parsed: unknown = await request.json();
		if (parsed !== null && parsed !== undefined) {
			if (!isPlainObject(parsed)) error(400, 'Invalid JSON body');
			body = parsed;
		}
	} catch (err) {
		if (err && typeof err === 'object' && 'status' in err) throw err;
		// Allow empty POST body to create a blank note
	}

	const content = typeof body.content === 'string' ? body.content : '';
	if (content.length > MAX_NOTE_CONTENT_LENGTH) {
		error(413, 'Note content exceeds maximum allowed size');
	}

	const created = await createUserNote(locals.user.id, {
		folderId: typeof body.folderId === 'string' ? body.folderId : null,
		title: typeof body.title === 'string' ? body.title : '',
		content
	});

	return json({ note: created }, { status: 201 });
};
