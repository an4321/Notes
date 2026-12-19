import type { FolderDTO, NoteDTO } from '#lib/types.ts';

/** Build recursive descendant sets for every folder to compute subtree note counts. */
export function buildDescendantsByFolder(folders: FolderDTO[]): Map<string, Set<string>> {
	const childrenMap = new Map<string, string[]>();
	for (const f of folders) {
		if (!f.parentId) continue;
		const list = childrenMap.get(f.parentId) ?? [];
		list.push(f.id);
		childrenMap.set(f.parentId, list);
	}

	const result = new Map<string, Set<string>>();
	for (const f of folders) {
		const set = new Set<string>();
		const stack = [f.id];
		while (stack.length > 0) {
			const id = stack.pop()!;
			if (set.has(id)) continue;
			set.add(id);
			for (const childId of childrenMap.get(id) ?? []) {
				stack.push(childId);
			}
		}
		result.set(f.id, set);
	}
	return result;
}

/** Count active notes per folder (including nested subfolders). */
export function computeFolderNoteCounts(
	folders: FolderDTO[],
	activeNotes: NoteDTO[],
	descendantsByFolder: Map<string, Set<string>>
): Map<string, number> {
	const counts = new Map<string, number>();
	const defaultId = folders.find((f) => f.isDefault)?.id ?? null;
	const folderIdSet = new Set(folders.map((f) => f.id));

	for (const f of folders) {
		const subtree = descendantsByFolder.get(f.id) ?? new Set([f.id]);
		let count = 0;
		for (const n of activeNotes) {
			const resolvedFolderId = n.folderId && folderIdSet.has(n.folderId) ? n.folderId : defaultId;
			if (resolvedFolderId && subtree.has(resolvedFolderId)) count++;
		}
		counts.set(f.id, count);
	}
	return counts;
}

/** Return a new Set containing all existing expanded IDs plus `folderId` and its ancestors. */
export function addFolderAncestors(
	expandedIds: Set<string>,
	folders: FolderDTO[],
	folderId: string | null
): Set<string> {
	if (!folderId) return expandedIds;
	const folderById = new Map(folders.map((f) => [f.id, f]));
	const next = new Set(expandedIds);
	let curr: string | null = folderId;
	while (curr) {
		next.add(curr);
		curr = folderById.get(curr)?.parentId ?? null;
	}
	return next;
}

export async function createFolderApi(name: string, parentId: string | null): Promise<FolderDTO | null> {
	const res = await fetch('/api/folders', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ name, parentId })
	});
	if (!res.ok) return null;
	const payload = (await res.json()) as { folder: FolderDTO };
	return payload.folder;
}

export async function renameFolderApi(folderId: string, name: string): Promise<boolean> {
	const res = await fetch(`/api/folders/${folderId}`, {
		method: 'PATCH',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ name })
	});
	return res.ok;
}

export async function moveFolderApi(
	folderId: string,
	parentId: string | null
): Promise<FolderDTO | null> {
	const res = await fetch(`/api/folders/${folderId}`, {
		method: 'PATCH',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ parentId })
	});
	if (!res.ok) return null;
	const payload = (await res.json()) as { folder: FolderDTO };
	return payload.folder;
}

export async function deleteFolderApi(
	folderId: string
): Promise<{ deletedFolderIds: string[]; trashedNoteIds: string[] } | null> {
	const res = await fetch(`/api/folders/${folderId}`, { method: 'DELETE' });
	if (!res.ok) return null;
	return (await res.json()) as { deletedFolderIds: string[]; trashedNoteIds: string[] };
}

export async function createNoteApi(folderId: string | null): Promise<NoteDTO | null> {
	const res = await fetch('/api/notes', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ folderId, title: '', content: '' })
	});
	if (!res.ok) return null;
	const payload = (await res.json()) as { note: NoteDTO };
	return payload.note;
}

export async function patchNoteApi(
	noteId: string,
	patch: Partial<Pick<NoteDTO, 'title' | 'content' | 'isPinned' | 'folderId'>>
): Promise<NoteDTO | null> {
	const res = await fetch(`/api/notes/${noteId}`, {
		method: 'PATCH',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(patch)
	});
	if (!res.ok) return null;
	const payload = (await res.json()) as { note: NoteDTO };
	return payload.note;
}

export async function deleteNoteApi(noteId: string, permanent = false): Promise<boolean> {
	const url = permanent ? `/api/notes/${noteId}?permanent=true` : `/api/notes/${noteId}`;
	const res = await fetch(url, { method: 'DELETE' });
	return res.ok;
}

export async function restoreNoteApi(noteId: string): Promise<NoteDTO | null> {
	const res = await fetch(`/api/notes/${noteId}/restore`, { method: 'POST' });
	if (!res.ok) return null;
	const payload = (await res.json()) as { note: NoteDTO };
	return payload.note;
}

export async function emptyTrashApi(): Promise<boolean> {
	const res = await fetch('/api/trash/empty', { method: 'POST' });
	return res.ok;
}
