import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { restoreUserNote } from '#lib/server/notes.ts';

export const POST: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) error(401, 'Unauthorized');

	const restored = await restoreUserNote(locals.user.id, params.id);
	if (!restored) error(404, 'Note not found');
	return json({ note: restored });
};
