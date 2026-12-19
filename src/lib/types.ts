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
	snippet?: string;
	contentLoaded?: boolean;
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

export type EditorMode = 'edit' | 'view';
export type ThemePreference = 'light' | 'dark' | 'system';
export type { AccentColor, AccentPreference } from './accent.ts';
