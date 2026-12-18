import { and, asc, desc, eq, inArray, isNotNull, lt } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { folder, note } from '#lib/server/db/schema.ts';
import type { FolderDTO, NoteDTO } from '#lib/types.ts';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export function serializeFolder(row: typeof folder.$inferSelect): FolderDTO {
	return {
		id: row.id,
		parentId: row.parentId,
		name: row.name,
		isDefault: row.isDefault,
		sortOrder: row.sortOrder,
		createdAt: row.createdAt.getTime(),
		updatedAt: row.updatedAt.getTime()
	};
}

export function serializeNote(row: typeof note.$inferSelect): NoteDTO {
	return {
		id: row.id,
		folderId: row.folderId,
		title: row.title,
		content: row.content,
		isPinned: row.isPinned,
		deletedAt: row.deletedAt ? row.deletedAt.getTime() : null,
		createdAt: row.createdAt.getTime(),
		updatedAt: row.updatedAt.getTime()
	};
}

const WELCOME_NOTE_CONTENT = `Welcome to **Magpie**, your distraction-free Markdown notes workspace inspired by Apple Notes.

### Quick Highlights
- [x] Organize notes into **nested folders** in the sidebar
- [x] Write in **Markdown** with seamless inline live preview
- [x] Click any checkbox to toggle it right in place, or click the **✓** icon to open clean **View Mode**
- [ ] Pin important notes to keep them at the top of your list
- [ ] Switch between **Light** and **Dark** mode anytime

### Markdown Formatting Examples
You can use *italic*, **bold**, ~~strikethrough~~, \`inline code\`, and [links](https://svelte.dev).

> "Simplicity is the ultimate sophistication."

\`\`\`ts
function greet(name: string) {
  return \`Hello, \${name}! Ready to take some notes?\`;
}
\`\`\`

| Shortcut | Action |
| --- | --- |
| \`Ctrl / ⌘ + B\` | Bold selection |
| \`Ctrl / ⌘ + I\` | Italic selection |
| \`Ctrl / ⌘ + K\` | Focus search |
| \`Ctrl / ⌘ + S\` | Save immediately |
| \`Ctrl / ⌘ + \\\` | Toggle sidebar |

---
Deleted notes stay safely in **Recently Deleted** for 30 days so you can recover them anytime.`;

export async function ensureUserWorkspace(userId: string): Promise<FolderDTO> {
	const existingFolders = await db
		.select()
		.from(folder)
		.where(eq(folder.userId, userId))
		.orderBy(asc(folder.sortOrder), asc(folder.createdAt));

	const defaultFolder = existingFolders.find((f) => f.isDefault);
	if (defaultFolder) {
		return serializeFolder(defaultFolder);
	}

	// Brand-new account or missing default folder
	const now = new Date();
	const [createdDefault] = await db
		.insert(folder)
		.values({
			userId,
			name: 'Notes',
			isDefault: true,
			sortOrder: 0,
			createdAt: now,
			updatedAt: now
		})
		.returning();

	if (existingFolders.length === 0) {
		const [personalFolder] = await db
			.insert(folder)
			.values({
				userId,
				name: 'Personal',
				isDefault: false,
				sortOrder: 1,
				createdAt: new Date(now.getTime() + 1),
				updatedAt: new Date(now.getTime() + 1)
			})
			.returning();

		await db.insert(folder).values({
			userId,
			parentId: personalFolder.id,
			name: 'Ideas',
			isDefault: false,
			sortOrder: 0,
			createdAt: new Date(now.getTime() + 2),
			updatedAt: new Date(now.getTime() + 2)
		});

		await db.insert(note).values([
			{
				userId,
				folderId: createdDefault.id,
				title: 'Welcome to Magpie Notes',
				content: WELCOME_NOTE_CONTENT,
				isPinned: true,
				createdAt: now,
				updatedAt: now
			},
			{
				userId,
				folderId: personalFolder.id,
				title: 'Reading & Project Checklist',
				content: `Keep track of books, side projects, and weekly goals here.\n\n### This Week\n- [ ] Outline Q1 milestones\n- [ ] Clean up bookmarks & references\n- [x] Set up Magpie Notes workspace\n\n### Notes\nAdd subfolders under **Personal** by hovering over any folder in the sidebar and clicking the **+** button.`,
				isPinned: false,
				createdAt: new Date(now.getTime() - 1000 * 60 * 45),
				updatedAt: new Date(now.getTime() - 1000 * 60 * 45)
			}
		]);
	}

	return serializeFolder(createdDefault);
}

export async function purgeExpiredTrash(userId: string): Promise<void> {
	const cutoff = new Date(Date.now() - THIRTY_DAYS_MS);
	await db
		.delete(note)
		.where(and(eq(note.userId, userId), isNotNull(note.deletedAt), lt(note.deletedAt, cutoff)));
}

export async function listUserWorkspace(userId: string): Promise<{
	folders: FolderDTO[];
	notes: NoteDTO[];
}> {
	await ensureUserWorkspace(userId);
	await purgeExpiredTrash(userId);

	const [folders, notes] = await Promise.all([
		db
			.select()
			.from(folder)
			.where(eq(folder.userId, userId))
			.orderBy(desc(folder.isDefault), asc(folder.sortOrder), asc(folder.name)),
		db
			.select()
			.from(note)
			.where(eq(note.userId, userId))
			.orderBy(desc(note.isPinned), desc(note.updatedAt))
	]);

	return {
		folders: folders.map(serializeFolder),
		notes: notes.map(serializeNote)
	};
}

export async function getDescendantFolderIds(
	userId: string,
	rootFolderId: string
): Promise<string[]> {
	const allFolders = await db
		.select({ id: folder.id, parentId: folder.parentId })
		.from(folder)
		.where(eq(folder.userId, userId));

	const childrenByParent = new Map<string, string[]>();
	for (const f of allFolders) {
		if (!f.parentId) continue;
		const list = childrenByParent.get(f.parentId) ?? [];
		list.push(f.id);
		childrenByParent.set(f.parentId, list);
	}

	const visited = new Set<string>();
	const stack = [rootFolderId];
	while (stack.length > 0) {
		const current = stack.pop()!;
		if (visited.has(current)) continue;
		visited.add(current);
		const children = childrenByParent.get(current);
		if (children) {
			for (const childId of children) stack.push(childId);
		}
	}

	return Array.from(visited);
}

export async function createUserFolder(
	userId: string,
	input: { name: string; parentId?: string | null }
): Promise<FolderDTO> {
	const trimmed = input.name.trim();
	if (!trimmed) {
		throw new Error('Folder name is required');
	}

	let parentId: string | null = input.parentId ?? null;
	if (parentId) {
		const [parent] = await db
			.select()
			.from(folder)
			.where(and(eq(folder.id, parentId), eq(folder.userId, userId)));
		if (!parent) {
			throw new Error('Parent folder not found');
		}
		if (parent.isDefault) {
			// Default "Notes" folder sits at top level; don't nest under it
			parentId = null;
		}
	}

	const now = new Date();
	const [created] = await db
		.insert(folder)
		.values({
			userId,
			parentId,
			name: trimmed.slice(0, 80),
			isDefault: false,
			createdAt: now,
			updatedAt: now
		})
		.returning();

	return serializeFolder(created);
}

export async function updateUserFolder(
	userId: string,
	folderId: string,
	input: { name?: string; parentId?: string | null }
): Promise<FolderDTO | null> {
	const [existing] = await db
		.select()
		.from(folder)
		.where(and(eq(folder.id, folderId), eq(folder.userId, userId)));

	if (!existing) return null;

	const updates: Partial<typeof folder.$inferInsert> = {
		updatedAt: new Date()
	};

	if (input.name !== undefined) {
		const trimmed = input.name.trim();
		if (!trimmed) {
			throw new Error('Folder name cannot be empty');
		}
		if (existing.isDefault) {
			throw new Error('The default Notes folder cannot be renamed');
		}
		updates.name = trimmed.slice(0, 80);
	}

	if (input.parentId !== undefined) {
		if (existing.isDefault && input.parentId !== null) {
			throw new Error('The default Notes folder cannot be nested');
		}
		if (input.parentId === null) {
			updates.parentId = null;
		} else {
			const descendants = await getDescendantFolderIds(userId, folderId);
			if (descendants.includes(input.parentId)) {
				throw new Error('Cannot move a folder into itself or its subfolder');
			}
			const [parent] = await db
				.select()
				.from(folder)
				.where(and(eq(folder.id, input.parentId), eq(folder.userId, userId)));
			if (!parent || parent.isDefault) {
				throw new Error('Invalid destination folder');
			}
			updates.parentId = parent.id;
		}
	}

	const [updated] = await db
		.update(folder)
		.set(updates)
		.where(and(eq(folder.id, folderId), eq(folder.userId, userId)))
		.returning();

	return updated ? serializeFolder(updated) : null;
}

export async function deleteUserFolder(
	userId: string,
	folderId: string
): Promise<{ deletedFolderIds: string[]; trashedNoteIds: string[] } | null> {
	const [existing] = await db
		.select()
		.from(folder)
		.where(and(eq(folder.id, folderId), eq(folder.userId, userId)));

	if (!existing) return null;
	if (existing.isDefault) {
		throw new Error('The default Notes folder cannot be deleted');
	}

	const folderIds = await getDescendantFolderIds(userId, folderId);
	const now = new Date();

	// Move notes inside deleted folders into Recently Deleted
	const trashedNotes = await db
		.update(note)
		.set({
			folderId: null,
			isPinned: false,
			deletedAt: now,
			updatedAt: now
		})
		.where(and(eq(note.userId, userId), inArray(note.folderId, folderIds)))
		.returning({ id: note.id });

	// Delete the folders themselves
	await db.delete(folder).where(and(eq(folder.userId, userId), inArray(folder.id, folderIds)));

	return {
		deletedFolderIds: folderIds,
		trashedNoteIds: trashedNotes.map((n) => n.id)
	};
}

export async function createUserNote(
	userId: string,
	input: { folderId?: string | null; title?: string; content?: string }
): Promise<NoteDTO> {
	let targetFolderId = input.folderId ?? null;

	if (targetFolderId) {
		const [targetFolder] = await db
			.select()
			.from(folder)
			.where(and(eq(folder.id, targetFolderId), eq(folder.userId, userId)));
		if (!targetFolder) {
			targetFolderId = null;
		}
	}

	if (!targetFolderId) {
		const defaultFolder = await ensureUserWorkspace(userId);
		targetFolderId = defaultFolder.id;
	}

	const now = new Date();
	const [created] = await db
		.insert(note)
		.values({
			userId,
			folderId: targetFolderId,
			title: (input.title ?? '').slice(0, 300),
			content: input.content ?? '',
			isPinned: false,
			deletedAt: null,
			createdAt: now,
			updatedAt: now
		})
		.returning();

	return serializeNote(created);
}

export async function updateUserNote(
	userId: string,
	noteId: string,
	input: {
		title?: string;
		content?: string;
		folderId?: string | null;
		isPinned?: boolean;
	}
): Promise<NoteDTO | null> {
	const [existing] = await db
		.select()
		.from(note)
		.where(and(eq(note.id, noteId), eq(note.userId, userId)));

	if (!existing) return null;

	const updates: Partial<typeof note.$inferInsert> = {
		updatedAt: new Date()
	};

	if (input.title !== undefined) {
		updates.title = input.title.slice(0, 300);
	}
	if (input.content !== undefined) {
		updates.content = input.content;
	}
	if (input.isPinned !== undefined) {
		updates.isPinned = Boolean(input.isPinned) && !existing.deletedAt;
	}
	if (input.folderId !== undefined) {
		if (input.folderId === null) {
			const defaultFolder = await ensureUserWorkspace(userId);
			updates.folderId = defaultFolder.id;
		} else {
			const [targetFolder] = await db
				.select()
				.from(folder)
				.where(and(eq(folder.id, input.folderId), eq(folder.userId, userId)));
			if (!targetFolder) {
				throw new Error('Destination folder not found');
			}
			updates.folderId = targetFolder.id;
		}
	}

	const [updated] = await db
		.update(note)
		.set(updates)
		.where(and(eq(note.id, noteId), eq(note.userId, userId)))
		.returning();

	return updated ? serializeNote(updated) : null;
}

export async function softDeleteUserNote(userId: string, noteId: string): Promise<NoteDTO | null> {
	const now = new Date();
	const [updated] = await db
		.update(note)
		.set({
			deletedAt: now,
			isPinned: false,
			updatedAt: now
		})
		.where(and(eq(note.id, noteId), eq(note.userId, userId)))
		.returning();

	return updated ? serializeNote(updated) : null;
}

export async function restoreUserNote(userId: string, noteId: string): Promise<NoteDTO | null> {
	const [existing] = await db
		.select()
		.from(note)
		.where(and(eq(note.id, noteId), eq(note.userId, userId)));

	if (!existing) return null;

	let folderId = existing.folderId;
	if (folderId) {
		const [targetFolder] = await db
			.select()
			.from(folder)
			.where(and(eq(folder.id, folderId), eq(folder.userId, userId)));
		if (!targetFolder) {
			folderId = null;
		}
	}

	if (!folderId) {
		const defaultFolder = await ensureUserWorkspace(userId);
		folderId = defaultFolder.id;
	}

	const [updated] = await db
		.update(note)
		.set({
			folderId,
			deletedAt: null,
			updatedAt: new Date()
		})
		.where(and(eq(note.id, noteId), eq(note.userId, userId)))
		.returning();

	return updated ? serializeNote(updated) : null;
}

export async function permanentlyDeleteUserNote(userId: string, noteId: string): Promise<boolean> {
	const deleted = await db
		.delete(note)
		.where(and(eq(note.id, noteId), eq(note.userId, userId)))
		.returning({ id: note.id });
	return deleted.length > 0;
}

export async function emptyUserTrash(userId: string): Promise<string[]> {
	const deleted = await db
		.delete(note)
		.where(and(eq(note.userId, userId), isNotNull(note.deletedAt)))
		.returning({ id: note.id });
	return deleted.map((n) => n.id);
}
