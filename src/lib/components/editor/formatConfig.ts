import type { FormatAction } from '#lib/markdown.ts';

export interface FormatButtonSpec {
	action: FormatAction;
	title: string;
	shortcut?: string;
}

export const FORMAT_GROUPS: FormatButtonSpec[][] = [
	[
		{ action: 'heading', title: 'Heading' },
		{ action: 'bold', title: 'Bold', shortcut: '⌘B' },
		{ action: 'italic', title: 'Italic', shortcut: '⌘I' },
		{ action: 'strike', title: 'Strikethrough' }
	],
	[
		{ action: 'checklist', title: 'Checklist' },
		{ action: 'bullet', title: 'Bullet List' },
		{ action: 'number', title: 'Numbered List' },
		{ action: 'quote', title: 'Quote' }
	],
	[
		{ action: 'code', title: 'Inline Code' },
		{ action: 'codeblock', title: 'Code Block' },
		{ action: 'link', title: 'Insert Link' },
		{ action: 'table', title: 'Insert Table' },
		{ action: 'hr', title: 'Section Divider' }
	]
];

export const FLAT_FORMAT_BUTTONS: FormatButtonSpec[] = FORMAT_GROUPS.flat();

export interface VimBadgeStyle {
	label: string;
	pillClass: string;
}

export function getVimBadge(vimStatus: string): VimBadgeStyle {
	if (vimStatus === 'INSERT') {
		return {
			label: 'Insert',
			pillClass: 'border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
		};
	}
	if (vimStatus === 'VISUAL' || vimStatus === 'V-LINE' || vimStatus === 'V-BLOCK') {
		return {
			label: vimStatus === 'V-LINE' ? 'V-Line' : vimStatus === 'V-BLOCK' ? 'V-Block' : 'Visual',
			pillClass: 'border-purple-500/25 bg-purple-500/12 text-purple-700 dark:text-purple-300'
		};
	}
	if (vimStatus === 'REPLACE') {
		return {
			label: 'Replace',
			pillClass: 'border-[var(--notes-danger)]/25 bg-[var(--notes-danger-soft)] text-[var(--notes-danger)]'
		};
	}
	return {
		label: 'Normal',
		pillClass: 'border-amber-500/25 bg-amber-500/12 text-amber-700 dark:text-amber-300'
	};
}
