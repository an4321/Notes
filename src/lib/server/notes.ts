import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { getDb, type AppDatabase } from '#lib/server/db/index.ts';
import { folder, note } from '#lib/server/db/schema.ts';
import { stripMarkdown } from '#lib/markdown.ts';
import type { FolderDTO, NoteDTO } from '#lib/types.ts';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_NOTE_CONTENT_LENGTH = 2_000_000;
const SNIPPET_SOURCE_LENGTH = 360;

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
		snippet: stripMarkdown(row.content.slice(0, SNIPPET_SOURCE_LENGTH)),
		contentLoaded: true,
		isPinned: row.isPinned,
		deletedAt: row.deletedAt ? row.deletedAt.getTime() : null,
		createdAt: row.createdAt.getTime(),
		updatedAt: row.updatedAt.getTime()
	};
}

interface NoteSummaryRow {
	id: string;
	folderId: string | null;
	title: string;
	contentPreview: string;
	isPinned: boolean;
	deletedAt: Date | null;
	createdAt: Date;
	updatedAt: Date;
}

function serializeNoteSummary(row: NoteSummaryRow, fullContent?: string): NoteDTO {
	const loaded = fullContent !== undefined;
	return {
		id: row.id,
		folderId: row.folderId,
		title: row.title,
		content: loaded ? fullContent : '',
		snippet: stripMarkdown((loaded ? fullContent : row.contentPreview).slice(0, SNIPPET_SOURCE_LENGTH)),
		contentLoaded: loaded,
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
	const db = getDb();
	const [existingDefault] = await db
		.select()
		.from(folder)
		.where(and(eq(folder.userId, userId), eq(folder.isDefault, true)))
		.limit(1);

	if (existingDefault) {
		return serializeFolder(existingDefault);
	}

	const existingFolders = await db
		.select({ id: folder.id })
		.from(folder)
		.where(eq(folder.userId, userId))
		.limit(1);

	const now = new Date();
	const defaultFolderId = crypto.randomUUID();

	try {
		if (existingFolders.length === 0) {
			const personalFolderId = crypto.randomUUID();
			const ideasFolderId = crypto.randomUUID();

			// D1 does not support SQL BEGIN/COMMIT; db.batch executes atomically in a single transaction
			const [createdDefaults] = await db.batch([
				db
					.insert(folder)
					.values({
						id: defaultFolderId,
						userId,
						name: 'Notes',
						isDefault: true,
						sortOrder: 0,
						createdAt: now,
						updatedAt: now
					})
					.returning(),
				db.insert(folder).values({
					id: personalFolderId,
					userId,
					name: 'Personal',
					isDefault: false,
					sortOrder: 1,
					createdAt: new Date(now.getTime() + 1),
					updatedAt: new Date(now.getTime() + 1)
				}),
				db.insert(folder).values({
					id: ideasFolderId,
					userId,
					parentId: personalFolderId,
					name: 'Ideas',
					isDefault: false,
					sortOrder: 0,
					createdAt: new Date(now.getTime() + 2),
					updatedAt: new Date(now.getTime() + 2)
				}),
				db.insert(note).values([
					{
						userId,
						folderId: defaultFolderId,
						title: 'Welcome to Magpie Notes',
						content: WELCOME_NOTE_CONTENT,
						isPinned: true,
						createdAt: now,
						updatedAt: now
					},
					{
						userId,
						folderId: personalFolderId,
						title: 'Reading & Project Checklist',
						content: `Keep track of books, side projects, and weekly goals here.\n\n### This Week\n- [ ] Outline Q1 milestones\n- [ ] Clean up bookmarks & references\n- [x] Set up Magpie Notes workspace\n\n### Notes\nAdd subfolders under **Personal** by hovering over any folder in the sidebar and clicking the **+** button.`,
						isPinned: false,
						createdAt: new Date(now.getTime() - 1000 * 60 * 45),
						updatedAt: new Date(now.getTime() - 1000 * 60 * 45)
					}
				])
			]);

			return serializeFolder(createdDefaults[0]);
		}

		const [createdDefault] = await db
			.insert(folder)
			.values({
				id: defaultFolderId,
				userId,
				name: 'Notes',
				isDefault: true,
				sortOrder: 0,
				createdAt: now,
				updatedAt: now
			})
			.returning();

		return serializeFolder(createdDefault);
	} catch (err) {
		// Handle concurrent first-load unique-index race gracefully
		const [racedDefault] = await db
			.select()
			.from(folder)
			.where(and(eq(folder.userId, userId), eq(folder.isDefault, true)))
			.limit(1);
		if (racedDefault) {
			return serializeFolder(racedDefault);
		}
		throw err;
	}
}

export async function purgeExpiredTrash(userId: string): Promise<void> {
	const db = getDb();
	const cutoff = new Date(Date.now() - THIRTY_DAYS_MS);
	await db
		.delete(note)
		.where(and(eq(note.userId, userId), isNotNull(note.deletedAt), lt(note.deletedAt, cutoff)));
}

function queryFolderRows(db: AppDatabase, userId: string) {
	return db
		.select()
		.from(folder)
		.where(eq(folder.userId, userId))
		.orderBy(desc(folder.isDefault), asc(folder.sortOrder), asc(folder.name));
}

function queryNoteSummaryRows(db: AppDatabase, userId: string) {
	return db
		.select({
			id: note.id,
			folderId: note.folderId,
			title: note.title,
			contentPreview: sql<string>`substr(${note.content}, 1, ${SNIPPET_SOURCE_LENGTH})`,
			isPinned: note.isPinned,
			deletedAt: note.deletedAt,
			createdAt: note.createdAt,
			updatedAt: note.updatedAt
		})
		.from(note)
		.where(eq(note.userId, userId))
		.orderBy(desc(note.isPinned), desc(note.updatedAt));
}

export async function listUserFolders(userId: string): Promise<FolderDTO[]> {
	const db = getDb();
	let folders = await queryFolderRows(db, userId);
	if (!folders.some((f) => f.isDefault)) {
		await ensureUserWorkspace(userId);
		folders = await queryFolderRows(db, userId);
	}
	return folders.map(serializeFolder);
}

export async function listUserNotes(userId: string): Promise<NoteDTO[]> {
	const db = getDb();
	const cutoffMs = Date.now() - THIRTY_DAYS_MS;
	const rows = await db
		.select()
		.from(note)
		.where(eq(note.userId, userId))
		.orderBy(desc(note.isPinned), desc(note.updatedAt));

	const hasExpired = rows.some((n) => n.deletedAt && n.deletedAt.getTime() < cutoffMs);
	if (hasExpired) {
		await purgeExpiredTrash(userId);
	}

	return rows
		.filter((n) => !n.deletedAt || n.deletedAt.getTime() >= cutoffMs)
		.map(serializeNote);
}

export async function getUserNote(userId: string, noteId: string): Promise<NoteDTO | null> {
	const db = getDb();
	const [row] = await db
		.select()
		.from(note)
		.where(and(eq(note.id, noteId), eq(note.userId, userId)))
		.limit(1);
	return row ? serializeNote(row) : null;
}

export async function searchUserNotes(userId: string, rawQuery: string): Promise<NoteDTO[]> {
	const db = getDb();
	const q = rawQuery.trim();
	if (!q) return [];
	const escaped = q.replace(/[\\%_]/g, (ch) => `\\${ch}`);
	const pattern = `%${escaped}%`;

	const rows = await db
		.select({
			id: note.id,
			folderId: note.folderId,
			title: note.title,
			contentPreview: sql<string>`substr(${note.content}, 1, ${SNIPPET_SOURCE_LENGTH})`,
			isPinned: note.isPinned,
			deletedAt: note.deletedAt,
			createdAt: note.createdAt,
			updatedAt: note.updatedAt
		})
		.from(note)
		.where(
			and(
				eq(note.userId, userId),
				isNull(note.deletedAt),
				or(
					sql`${note.title} LIKE ${pattern} ESCAPE '\\' COLLATE NOCASE`,
					sql`${note.content} LIKE ${pattern} ESCAPE '\\' COLLATE NOCASE`
				)
			)
		)
		.orderBy(desc(note.isPinned), desc(note.updatedAt))
		.limit(100);

	return rows.map((row) => serializeNoteSummary(row));
}

export async function listUserWorkspace(userId: string): Promise<{
	folders: FolderDTO[];
	notes: NoteDTO[];
}> {
	const db = getDb();
	let [folders, noteSummaries] = await Promise.all([
		queryFolderRows(db, userId),
		queryNoteSummaryRows(db, userId)
	]);

	if (!folders.some((f) => f.isDefault)) {
		await ensureUserWorkspace(userId);
		[folders, noteSummaries] = await Promise.all([
			queryFolderRows(db, userId),
			queryNoteSummaryRows(db, userId)
		]);
	}

	const cutoffMs = Date.now() - THIRTY_DAYS_MS;
	const hasExpired = noteSummaries.some((n) => n.deletedAt && n.deletedAt.getTime() < cutoffMs);
	if (hasExpired) {
		await purgeExpiredTrash(userId);
		noteSummaries = noteSummaries.filter((n) => !n.deletedAt || n.deletedAt.getTime() >= cutoffMs);
	}

	// Only hydrate full content for the initial selected note; load others on demand
	const initialActive = noteSummaries.find((n) => !n.deletedAt);
	let initialContent: string | undefined;
	if (initialActive) {
		const [fullRow] = await db
			.select({ content: note.content })
			.from(note)
			.where(and(eq(note.id, initialActive.id), eq(note.userId, userId)))
			.limit(1);
		initialContent = fullRow?.content ?? '';
	}

	return {
		folders: folders.map(serializeFolder),
		notes: noteSummaries.map((row) =>
			serializeNoteSummary(row, initialActive && row.id === initialActive.id ? initialContent : undefined)
		)
	};
}

export async function getDescendantFolderIds(
	userId: string,
	rootFolderId: string
): Promise<string[]> {
	const db = getDb();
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
	const db = getDb();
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
	const db = getDb();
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
	const db = getDb();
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

	// D1 atomic batch: trash active notes, detach already-trashed notes, and delete folders
	const [trashedNotes] = await db.batch([
		db
			.update(note)
			.set({
				folderId: null,
				isPinned: false,
				deletedAt: now,
				updatedAt: now
			})
			.where(and(eq(note.userId, userId), inArray(note.folderId, folderIds), isNull(note.deletedAt)))
			.returning({ id: note.id }),
		db
			.update(note)
			.set({ folderId: null })
			.where(
				and(eq(note.userId, userId), inArray(note.folderId, folderIds), isNotNull(note.deletedAt))
			),
		db.delete(folder).where(and(eq(folder.userId, userId), inArray(folder.id, folderIds)))
	]);

	return {
		deletedFolderIds: folderIds,
		trashedNoteIds: trashedNotes.map((n) => n.id)
	};
}

export async function createUserNote(
	userId: string,
	input: { folderId?: string | null; title?: string; content?: string }
): Promise<NoteDTO> {
	const db = getDb();
	if (input.content && input.content.length > MAX_NOTE_CONTENT_LENGTH) {
		throw new Error('Note content exceeds maximum allowed size');
	}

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
	const db = getDb();
	if (input.content !== undefined && input.content.length > MAX_NOTE_CONTENT_LENGTH) {
		throw new Error('Note content exceeds maximum allowed size');
	}

	const updates: Partial<typeof note.$inferInsert> = {
		updatedAt: new Date()
	};

	if (input.title !== undefined) {
		updates.title = input.title.slice(0, 300);
	}
	if (input.content !== undefined) {
		updates.content = input.content;
	}

	// Fast path for auto-save (title/content only): single atomic UPDATE without prior SELECT
	if (input.isPinned === undefined && input.folderId === undefined) {
		const [updated] = await db
			.update(note)
			.set(updates)
			.where(and(eq(note.id, noteId), eq(note.userId, userId)))
			.returning();
		return updated ? serializeNote(updated) : null;
	}

	const [existing] = await db
		.select({ id: note.id, deletedAt: note.deletedAt })
		.from(note)
		.where(and(eq(note.id, noteId), eq(note.userId, userId)));

	if (!existing) return null;

	if (input.isPinned !== undefined) {
		updates.isPinned = Boolean(input.isPinned) && !existing.deletedAt;
	}
	if (input.folderId !== undefined) {
		if (input.folderId === null) {
			const defaultFolder = await ensureUserWorkspace(userId);
			updates.folderId = defaultFolder.id;
		} else {
			const [targetFolder] = await db
				.select({ id: folder.id })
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
	const db = getDb();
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
	const db = getDb();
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
	const db = getDb();
	const deleted = await db
		.delete(note)
		.where(and(eq(note.id, noteId), eq(note.userId, userId)))
		.returning({ id: note.id });
	return deleted.length > 0;
}

export async function emptyUserTrash(userId: string): Promise<string[]> {
	const db = getDb();
	const deleted = await db
		.delete(note)
		.where(and(eq(note.userId, userId), isNotNull(note.deletedAt)))
		.returning({ id: note.id });
	return deleted.map((n) => n.id);
}
