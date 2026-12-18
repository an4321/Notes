import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { emptyUserTrash } from '#lib/server/notes.ts';

export const POST: RequestHandler = async ({ locals }) => {
	if (!locals.user) error(401, 'Unauthorized');

	const deletedIds = await emptyUserTrash(locals.user.id);
	return json({ deletedIds });
};
