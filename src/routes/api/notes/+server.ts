import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createUserNote, listUserWorkspace } from '#lib/server/notes.ts';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) error(401, 'Unauthorized');
	const { notes } = await listUserWorkspace(locals.user.id);
	return json({ notes });
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) error(401, 'Unauthorized');

	let body: { folderId?: unknown; title?: unknown; content?: unknown } = {};
	try {
		body = await request.json();
	} catch {
		// Allow empty POST body to create a blank note
	}

	const created = await createUserNote(locals.user.id, {
		folderId: typeof body.folderId === 'string' ? body.folderId : null,
		title: typeof body.title === 'string' ? body.title : '',
		content: typeof body.content === 'string' ? body.content : ''
	});

	return json({ note: created }, { status: 201 });
};
