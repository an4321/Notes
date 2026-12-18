export interface FolderDTO {
	id: string;
	parentId: string | null;
	name: string;
	isDefault: boolean;
	sortOrder: number;
	createdAt: number;
	updatedAt: number;
}

export interface NoteDTO {
	id: string;
	folderId: string | null;
	title: string;
	content: string;
	isPinned: boolean;
	deletedAt: number | null;
	createdAt: number;
	updatedAt: number;
}

export interface UserSummary {
	id: string;
	name: string;
	email: string;
	image?: string | null;
}

export type ViewSelection =
	| { type: 'all' }
	| { type: 'trash' }
	| { type: 'folder'; folderId: string };

export type EditorMode = 'edit' | 'view';
export type SortBy = 'updatedAt' | 'createdAt' | 'title';
export type ThemePreference = 'light' | 'dark' | 'system';
