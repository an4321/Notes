import { relations, sql } from 'drizzle-orm';
import {
	index,
	integer,
	sqliteTable,
	text,
	uniqueIndex,
	type AnySQLiteColumn
} from 'drizzle-orm/sqlite-core';
import { user } from './auth.schema';

export const folder = sqliteTable(
	'folder',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		parentId: text('parent_id').references((): AnySQLiteColumn => folder.id, {
			onDelete: 'set null'
		}),
		name: text('name').notNull(),
		isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
		sortOrder: integer('sort_order').notNull().default(0),
		createdAt: integer('created_at', { mode: 'timestamp_ms' })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.notNull(),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.$onUpdate(() => new Date())
			.notNull()
	},
	(table) => [
		index('folder_userId_idx').on(table.userId),
		index('folder_parentId_idx').on(table.parentId),
		uniqueIndex('folder_userId_default_uidx')
			.on(table.userId)
			.where(sql`${table.isDefault} = 1`)
	]
);

export const note = sqliteTable(
	'note',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		folderId: text('folder_id').references(() => folder.id, { onDelete: 'set null' }),
		title: text('title').notNull().default(''),
		content: text('content').notNull().default(''),
		isPinned: integer('is_pinned', { mode: 'boolean' }).notNull().default(false),
		deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
		createdAt: integer('created_at', { mode: 'timestamp_ms' })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.notNull(),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.$onUpdate(() => new Date())
			.notNull()
	},
	(table) => [
		index('note_userId_idx').on(table.userId),
		index('note_folderId_idx').on(table.folderId),
		index('note_deletedAt_idx').on(table.deletedAt),
		index('note_userId_deletedAt_idx').on(table.userId, table.deletedAt),
		index('note_userId_pinned_updated_idx').on(table.userId, table.isPinned, table.updatedAt)
	]
);

export const folderRelations = relations(folder, ({ one, many }) => ({
	user: one(user, {
		fields: [folder.userId],
		references: [user.id]
	}),
	parent: one(folder, {
		fields: [folder.parentId],
		references: [folder.id],
		relationName: 'folder_hierarchy'
	}),
	children: many(folder, {
		relationName: 'folder_hierarchy'
	}),
	notes: many(note)
}));

export const noteRelations = relations(note, ({ one }) => ({
	user: one(user, {
		fields: [note.userId],
		references: [user.id]
	}),
	folder: one(folder, {
		fields: [note.folderId],
		references: [folder.id]
	})
}));

export * from './auth.schema';
