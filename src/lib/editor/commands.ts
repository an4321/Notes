import { EditorSelection } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { FormatAction } from '#lib/markdown.ts';
import { INDENT_SPACES, matchPointLine } from '#lib/fold.ts';

/** Compute how many leading characters make up one indent unit (1 tab or up to 4 spaces). */
function getOneIndentUnitRemoveLength(leadingWs: string): number {
	if (leadingWs.length === 0) return 0;
	if (leadingWs.startsWith('\t')) return 1;
	let count = 0;
	while (count < INDENT_SPACES && count < leadingWs.length && leadingWs[count] === ' ') {
		count++;
	}
	return count;
}

/** Smart Enter continuation for checklists, points/lists, and fenced code blocks. */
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

	const taskMatch = textBeforeCursor.match(/^([ \t]*)([-*+]\s+\[[ xX]\]\s+)(.*)$/);
	if (taskMatch) {
		const leadingWs = taskMatch[1];
		const marker = taskMatch[2];
		const contentBefore = taskMatch[3];
		if (!contentBefore.trim() && !textAfterCursor.trim()) {
			const removeLen = getOneIndentUnitRemoveLength(leadingWs);
			if (removeLen > 0) {
				const nextPrefix = `${leadingWs.slice(removeLen)}${marker}`;
				view.dispatch({
					changes: { from: line.from, to: line.to, insert: nextPrefix },
					selection: EditorSelection.cursor(line.from + nextPrefix.length)
				});
				return true;
			}
			view.dispatch({
				changes: { from: line.from, to: line.to, insert: '' },
				selection: EditorSelection.cursor(line.from)
			});
			return true;
		}
		const prefix = `${leadingWs}${marker.replace(/\[[xX]\]/, '[ ]')}`;
		view.dispatch({
			changes: { from: sel.head, to: sel.head, insert: `\n${prefix}` },
			selection: EditorSelection.cursor(sel.head + 1 + prefix.length)
		});
		return true;
	}

	const bulletMatch = textBeforeCursor.match(/^([ \t]*)([-*+]\s+)(.*)$/);
	if (bulletMatch) {
		const leadingWs = bulletMatch[1];
		const marker = bulletMatch[2];
		const contentBefore = bulletMatch[3];
		if (!contentBefore.trim() && !textAfterCursor.trim()) {
			const removeLen = getOneIndentUnitRemoveLength(leadingWs);
			if (removeLen > 0) {
				const nextPrefix = `${leadingWs.slice(removeLen)}${marker}`;
				view.dispatch({
					changes: { from: line.from, to: line.to, insert: nextPrefix },
					selection: EditorSelection.cursor(line.from + nextPrefix.length)
				});
				return true;
			}
			view.dispatch({
				changes: { from: line.from, to: line.to, insert: '' },
				selection: EditorSelection.cursor(line.from)
			});
			return true;
		}
		const prefix = `${leadingWs}${marker}`;
		view.dispatch({
			changes: { from: sel.head, to: sel.head, insert: `\n${prefix}` },
			selection: EditorSelection.cursor(sel.head + 1 + prefix.length)
		});
		return true;
	}

	const orderedMatch = textBeforeCursor.match(/^([ \t]*)(\d+)(\.\s+)(.*)$/);
	if (orderedMatch) {
		const leadingWs = orderedMatch[1];
		const numStr = orderedMatch[2];
		const dotSpace = orderedMatch[3];
		const contentBefore = orderedMatch[4];
		if (!contentBefore.trim() && !textAfterCursor.trim()) {
			const removeLen = getOneIndentUnitRemoveLength(leadingWs);
			if (removeLen > 0) {
				const nextPrefix = `${leadingWs.slice(removeLen)}${numStr}${dotSpace}`;
				view.dispatch({
					changes: { from: line.from, to: line.to, insert: nextPrefix },
					selection: EditorSelection.cursor(line.from + nextPrefix.length)
				});
				return true;
			}
			view.dispatch({
				changes: { from: line.from, to: line.to, insert: '' },
				selection: EditorSelection.cursor(line.from)
			});
			return true;
		}
		const nextPrefix = `${leadingWs}${Number(numStr) + 1}${dotSpace}`;
		view.dispatch({
			changes: { from: sel.head, to: sel.head, insert: `\n${nextPrefix}` },
			selection: EditorSelection.cursor(sel.head + 1 + nextPrefix.length)
		});
		return true;
	}

	return false;
}

/** Smart Backspace for 4-space indented points: outdent cleanly by one 4-space tab or unwrap top-level marker. */
export function smartMarkdownBackspace(view: EditorView): boolean {
	const sel = view.state.selection.main;
	if (!sel.empty) return false;

	const line = view.state.doc.lineAt(sel.head);
	const col = sel.head - line.from;
	if (col === 0) return false;

	const point = matchPointLine(line.text);
	if (point) {
		const leadingWs = line.text.slice(0, point.markerStart);

		// Cursor right after marker (e.g. `    - |text` or `- |text`)
		if (col === point.contentStart) {
			const removeLen = getOneIndentUnitRemoveLength(leadingWs);
			if (removeLen > 0) {
				view.dispatch({
					changes: { from: line.from, to: line.from + removeLen, insert: '' },
					selection: EditorSelection.cursor(sel.head - removeLen)
				});
				return true;
			}
			// Top-level bullet or task: remove the marker cleanly in one Backspace
			if (point.kind === 'bullet' || point.kind === 'task') {
				view.dispatch({
					changes: { from: line.from, to: line.from + point.contentStart, insert: '' },
					selection: EditorSelection.cursor(line.from)
				});
				return true;
			}
		}

		// Cursor right before marker on an indented point (e.g. `    |- text`)
		if (col === point.markerStart && leadingWs.length > 0) {
			const removeLen = getOneIndentUnitRemoveLength(leadingWs);
			if (removeLen > 0) {
				view.dispatch({
					changes: { from: line.from, to: line.from + removeLen, insert: '' },
					selection: EditorSelection.cursor(sel.head - removeLen)
				});
				return true;
			}
		}
	}

	// On a plain indented line where cursor is at the end of leading 4-space indentation, delete one 4-space stop
	const textBeforeCursor = line.text.slice(0, col);
	if (/^[ ]+$/.test(textBeforeCursor) && textBeforeCursor.length >= INDENT_SPACES) {
		const removeLen = textBeforeCursor.length % INDENT_SPACES || INDENT_SPACES;
		view.dispatch({
			changes: { from: sel.head - removeLen, to: sel.head, insert: '' },
			selection: EditorSelection.cursor(sel.head - removeLen)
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
