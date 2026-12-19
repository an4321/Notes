import { EditorSelection } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { FormatAction } from '#lib/markdown.ts';

/** Smart Enter continuation for checklists, lists, and fenced code blocks. */
export function smartMarkdownEnter(view: EditorView): boolean {
	const sel = view.state.selection.main;
	if (!sel.empty) return false;

	const line = view.state.doc.lineAt(sel.head);
	const textBeforeCursor = line.text.slice(0, sel.head - line.from);
	const textAfterCursor = line.text.slice(sel.head - line.from);

	// Auto-expand ```lang into fenced code block
	if (/^```[\w-]*$/.test(textBeforeCursor.trim()) && !textAfterCursor.trim()) {
		const insert = `\n\n\`\`\``;
		view.dispatch({
			changes: { from: sel.head, to: sel.head, insert },
			selection: EditorSelection.cursor(sel.head + 1)
		});
		return true;
	}

	const taskMatch = textBeforeCursor.match(/^(\s*[-*+]\s+\[[ xX]\]\s+)(.*)$/);
	if (taskMatch) {
		if (!taskMatch[2].trim() && !textAfterCursor.trim()) {
			view.dispatch({
				changes: { from: line.from, to: line.to, insert: '' },
				selection: EditorSelection.cursor(line.from)
			});
			return true;
		}
		const prefix = taskMatch[1].replace(/\[[xX]\]/, '[ ]');
		view.dispatch({
			changes: { from: sel.head, to: sel.head, insert: `\n${prefix}` },
			selection: EditorSelection.cursor(sel.head + 1 + prefix.length)
		});
		return true;
	}

	const bulletMatch = textBeforeCursor.match(/^(\s*[-*+]\s+)(.*)$/);
	if (bulletMatch) {
		if (!bulletMatch[2].trim() && !textAfterCursor.trim()) {
			view.dispatch({
				changes: { from: line.from, to: line.to, insert: '' },
				selection: EditorSelection.cursor(line.from)
			});
			return true;
		}
		view.dispatch({
			changes: { from: sel.head, to: sel.head, insert: `\n${bulletMatch[1]}` },
			selection: EditorSelection.cursor(sel.head + 1 + bulletMatch[1].length)
		});
		return true;
	}

	const orderedMatch = textBeforeCursor.match(/^(\s*)(\d+)(\.\s+)(.*)$/);
	if (orderedMatch) {
		if (!orderedMatch[4].trim() && !textAfterCursor.trim()) {
			view.dispatch({
				changes: { from: line.from, to: line.to, insert: '' },
				selection: EditorSelection.cursor(line.from)
			});
			return true;
		}
		const nextPrefix = `${orderedMatch[1]}${Number(orderedMatch[2]) + 1}${orderedMatch[3]}`;
		view.dispatch({
			changes: { from: sel.head, to: sel.head, insert: `\n${nextPrefix}` },
			selection: EditorSelection.cursor(sel.head + 1 + nextPrefix.length)
		});
		return true;
	}

	return false;
}

/** Multi-line aware formatting commands for toolbar actions and shortcuts. */
export function applyEditorFormat(view: EditorView, action: FormatAction) {
	const state = view.state;
	const doc = state.doc;
	const sel = state.selection.main;
	const from = sel.from;
	const to = sel.to;
	const selected = doc.sliceString(from, to);

	const wrapInline = (prefix: string, suffix: string) => {
		if (
			selected.startsWith(prefix) &&
			selected.endsWith(suffix) &&
			selected.length >= prefix.length + suffix.length
		) {
			const inner = selected.slice(prefix.length, selected.length - suffix.length);
			view.dispatch({
				changes: { from, to, insert: inner },
				selection: EditorSelection.cursor(from + inner.length)
			});
			view.focus();
			return;
		}

		const insert = `${prefix}${selected}${suffix}`;
		const cursorPos = selected ? from + insert.length : from + prefix.length;
		view.dispatch({
			changes: { from, to, insert },
			selection: EditorSelection.cursor(cursorPos)
		});
		view.focus();
	};

	const prefixSelectedLines = (prefix: string) => {
		const startLine = doc.lineAt(from).number;
		const endLine = doc.lineAt(to).number;
		const lines: string[] = [];
		for (let ln = startLine; ln <= endLine; ln++) {
			lines.push(doc.line(ln).text);
		}
		const allHavePrefix = lines.every((l) => l.startsWith(prefix));
		const nextLines = lines.map((l) =>
			allHavePrefix ? l.slice(prefix.length) : `${prefix}${l}`
		);
		const blockFrom = doc.line(startLine).from;
		const blockTo = doc.line(endLine).to;
		const insert = nextLines.join('\n');
		const cursorPos = sel.empty
			? Math.max(blockFrom, sel.head + (allHavePrefix ? -prefix.length : prefix.length))
			: blockFrom + insert.length;
		view.dispatch({
			changes: { from: blockFrom, to: blockTo, insert },
			selection: EditorSelection.cursor(cursorPos)
		});
		view.focus();
	};

	switch (action) {
		case 'bold':
			wrapInline('**', '**');
			return;
		case 'italic':
			wrapInline('*', '*');
			return;
		case 'strike':
			wrapInline('~~', '~~');
			return;
		case 'code':
			wrapInline('`', '`');
			return;
		case 'heading':
			prefixSelectedLines('## ');
			return;
		case 'quote':
			prefixSelectedLines('> ');
			return;
		case 'bullet':
			prefixSelectedLines('- ');
			return;
		case 'checklist':
			prefixSelectedLines('- [ ] ');
			return;
		case 'number': {
			const startLine = doc.lineAt(from).number;
			const endLine = doc.lineAt(to).number;
			const lines: string[] = [];
			for (let ln = startLine; ln <= endLine; ln++) {
				lines.push(doc.line(ln).text);
			}
			const allNumbered = lines.every((l) => /^\d+\.\s+/.test(l));
			const nextLines = lines.map((l, idx) =>
				allNumbered ? l.replace(/^\d+\.\s+/, '') : `${idx + 1}. ${l.replace(/^\d+\.\s+/, '')}`
			);
			const blockFrom = doc.line(startLine).from;
			const blockTo = doc.line(endLine).to;
			const insert = nextLines.join('\n');
			const cursorPos = sel.empty
				? Math.max(blockFrom, sel.head + (nextLines[0].length - lines[0].length))
				: blockFrom + insert.length;
			view.dispatch({
				changes: { from: blockFrom, to: blockTo, insert },
				selection: EditorSelection.cursor(cursorPos)
			});
			view.focus();
			return;
		}
		case 'codeblock': {
			const line = doc.lineAt(from);
			const needsLeadingNewline = from > line.from;
			const prefix = needsLeadingNewline ? '\n```\n' : '```\n';
			const suffix = '\n```\n';
			const insert = `${prefix}${selected}${suffix}`;
			view.dispatch({
				changes: { from, to, insert },
				selection: EditorSelection.cursor(from + prefix.length + selected.length)
			});
			view.focus();
			return;
		}
		case 'link': {
			const insert = `[${selected}]()`;
			const cursorPos = selected ? from + selected.length + 3 : from + 1;
			view.dispatch({
				changes: { from, to, insert },
				selection: EditorSelection.cursor(cursorPos)
			});
			view.focus();
			return;
		}
		case 'table': {
			const line = doc.lineAt(from);
			const prefix = from > line.from ? '\n\n' : '';
			const snippet = `| Column 1 | Column 2 |\n| --- | --- |\n| Value 1 | Value 2 |\n`;
			const insert = `${prefix}${snippet}`;
			view.dispatch({
				changes: { from, to, insert },
				selection: EditorSelection.cursor(from + prefix.length + 2)
			});
			view.focus();
			return;
		}
		case 'hr': {
			const line = doc.lineAt(from);
			const prefix = from > line.from ? '\n\n' : '';
			const insert = `${prefix}---\n\n`;
			view.dispatch({
				changes: { from, to, insert },
				selection: EditorSelection.cursor(from + insert.length)
			});
			view.focus();
			return;
		}
	}
}
