import type { EditorState, Range } from '@codemirror/state';
import {
	Decoration,
	EditorView,
	ViewPlugin,
	WidgetType,
	type DecorationSet,
	type ViewUpdate
} from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import { getIndentMetrics, matchPointLine } from '#lib/fold.ts';

class CheckboxWidget extends WidgetType {
	checked: boolean;
	pos: number;

	constructor(checked: boolean, pos: number) {
		super();
		this.checked = checked;
		this.pos = pos;
	}

	eq(other: CheckboxWidget): boolean {
		return this.checked === other.checked && this.pos === other.pos;
	}

	toDOM(view: EditorView): HTMLElement {
		const wrap = document.createElement('span');
		wrap.className = 'cm-md-checkbox-wrap';

		const input = document.createElement('input');
		input.type = 'checkbox';
		input.checked = this.checked;
		input.className = 'cm-md-checkbox';
		input.setAttribute('aria-label', 'Toggle task item');
		input.onmousedown = (e) => {
			e.preventDefault();
		};
		input.onclick = (e) => {
			e.preventDefault();
			e.stopPropagation();
			const slice = view.state.doc.sliceString(this.pos, this.pos + 3);
			if (slice === '[ ]' || slice === '[x]' || slice === '[X]') {
				view.dispatch({
					changes: {
						from: this.pos,
						to: this.pos + 3,
						insert: this.checked ? '[ ]' : '[x]'
					}
				});
			}
		};
		wrap.appendChild(input);
		return wrap;
	}

	ignoreEvent(): boolean {
		return true;
	}
}

class BulletWidget extends WidgetType {
	eq(): boolean {
		return true;
	}

	toDOM(): HTMLElement {
		const span = document.createElement('span');
		span.className = 'cm-md-bullet';
		span.setAttribute('aria-hidden', 'true');
		const dot = document.createElement('span');
		dot.className = 'cm-md-bullet-dot';
		span.appendChild(dot);
		return span;
	}
}

class EmptyIndentWidget extends WidgetType {
	eq(): boolean {
		return true;
	}

	toDOM(): HTMLElement {
		const span = document.createElement('span');
		span.className = 'cm-indent-placeholder';
		span.textContent = '\u200B';
		return span;
	}
}

class HorizontalRuleWidget extends WidgetType {
	eq(): boolean {
		return true;
	}

	toDOM(): HTMLElement {
		const hr = document.createElement('div');
		hr.className = 'cm-md-hr';
		return hr;
	}
}

function selectionOverlaps(state: EditorState, from: number, to: number): boolean {
	for (const range of state.selection.ranges) {
		if (range.from <= to && range.to >= from) return true;
	}
	return false;
}

function buildLivePreviewDecorations(view: EditorView): DecorationSet {
	const state = view.state;
	const doc = state.doc;
	const marks: Range<Decoration>[] = [];
	const replaces: Array<{ from: number; to: number; deco: Decoration }> = [];
	const styledLines = new Set<string>();
	const fencedLines = new Set<number>();

	const addLineClass = (lineFrom: number, cls: string, extraAttrs?: Record<string, string>) => {
		const key = `${lineFrom}:${cls}`;
		if (styledLines.has(key)) return;
		styledLines.add(key);
		marks.push(Decoration.line({ attributes: { class: cls, ...extraAttrs } }).range(lineFrom));
	};

	const addReplace = (from: number, to: number, deco: Decoration) => {
		if (from >= to) return;
		// Never cross a line break inside a ViewPlugin decoration
		if (doc.lineAt(from).number !== doc.lineAt(to).number) return;
		replaces.push({ from, to, deco });
	};

	const tree = syntaxTree(state);

	for (const { from, to } of view.visibleRanges) {
		tree.iterate({
			from,
			to,
			enter(node) {
				const name = node.name;

				// Headings (# .. ######)
				if (name.startsWith('ATXHeading')) {
					const level = Number(name.slice('ATXHeading'.length)) || 2;
					const line = doc.lineAt(node.from);
					addLineClass(line.from, `cm-md-heading cm-md-h${level}`);

					const lineActive = selectionOverlaps(state, line.from, line.to);
					const hashMatch = line.text.match(/^(#{1,6}\s+)/);
					if (hashMatch) {
						const prefixEnd = line.from + hashMatch[1].length;
						if (!lineActive) {
							addReplace(line.from, prefixEnd, Decoration.replace({}));
						} else {
							marks.push(Decoration.mark({ class: 'cm-md-syntax' }).range(line.from, prefixEnd));
						}
					}
					return;
				}

				// Horizontal rule ---
				if (name === 'HorizontalRule') {
					const line = doc.lineAt(node.from);
					const lineActive = selectionOverlaps(state, line.from, line.to);
					if (!lineActive) {
						addReplace(
							line.from,
							line.to,
							Decoration.replace({ widget: new HorizontalRuleWidget() })
						);
					} else {
						marks.push(Decoration.mark({ class: 'cm-md-syntax' }).range(node.from, node.to));
					}
					return;
				}

				// Blockquote
				if (name === 'Blockquote') {
					const startLine = doc.lineAt(node.from).number;
					const endLine = doc.lineAt(node.to).number;
					for (let ln = startLine; ln <= endLine; ln++) {
						const line = doc.line(ln);
						addLineClass(line.from, 'cm-md-quote');
						const qMatch = line.text.match(/^(\s*>\s?)/);
						if (qMatch) {
							const qEnd = line.from + qMatch[1].length;
							if (!selectionOverlaps(state, line.from, line.to)) {
								addReplace(line.from, qEnd, Decoration.replace({}));
							} else {
								marks.push(Decoration.mark({ class: 'cm-md-syntax' }).range(line.from, qEnd));
							}
						}
					}
					return;
				}

				// Fenced Code Block
				if (name === 'FencedCode') {
					const startLine = doc.lineAt(node.from).number;
					const endLine = doc.lineAt(node.to).number;
					const blockActive = selectionOverlaps(state, node.from, node.to);
					for (let ln = startLine; ln <= endLine; ln++) {
						fencedLines.add(ln);
						const line = doc.line(ln);
						let cls = 'cm-md-codeblock';
						if (ln === startLine) cls += ' cm-md-codeblock-start';
						if (ln === endLine) cls += ' cm-md-codeblock-end';
						addLineClass(line.from, cls, { spellcheck: 'false' });
						if (ln === startLine || ln === endLine) {
							marks.push(
								Decoration.mark({
									class: blockActive ? 'cm-md-syntax' : 'cm-md-fence-dim'
								}).range(line.from, line.to)
							);
						}
					}
					return false;
				}

				// GFM Table
				if (name === 'Table') {
					const startLine = doc.lineAt(node.from).number;
					const endLine = doc.lineAt(node.to).number;
					for (let ln = startLine; ln <= endLine; ln++) {
						const line = doc.line(ln);
						addLineClass(
							line.from,
							ln === startLine ? 'cm-md-table cm-md-table-header' : 'cm-md-table'
						);
					}
					return;
				}

				// StrongEmphasis (**bold** or __bold__)
				if (name === 'StrongEmphasis') {
					const active = selectionOverlaps(state, node.from, node.to);
					const raw = doc.sliceString(node.from, node.to);
					if (raw.length >= 4 && (raw.startsWith('**') || raw.startsWith('__'))) {
						marks.push(
							Decoration.mark({ class: 'cm-md-strong' }).range(node.from + 2, node.to - 2)
						);
						if (!active) {
							addReplace(node.from, node.from + 2, Decoration.replace({}));
							addReplace(node.to - 2, node.to, Decoration.replace({}));
						} else {
							marks.push(Decoration.mark({ class: 'cm-md-syntax' }).range(node.from, node.from + 2));
							marks.push(Decoration.mark({ class: 'cm-md-syntax' }).range(node.to - 2, node.to));
						}
					}
					return;
				}

				// Emphasis (*italic* or _italic_)
				if (name === 'Emphasis') {
					const active = selectionOverlaps(state, node.from, node.to);
					const raw = doc.sliceString(node.from, node.to);
					if (raw.length >= 2 && (raw.startsWith('*') || raw.startsWith('_'))) {
						marks.push(Decoration.mark({ class: 'cm-md-em' }).range(node.from + 1, node.to - 1));
						if (!active) {
							addReplace(node.from, node.from + 1, Decoration.replace({}));
							addReplace(node.to - 1, node.to, Decoration.replace({}));
						} else {
							marks.push(Decoration.mark({ class: 'cm-md-syntax' }).range(node.from, node.from + 1));
							marks.push(Decoration.mark({ class: 'cm-md-syntax' }).range(node.to - 1, node.to));
						}
					}
					return;
				}

				// Strikethrough (~~text~~)
				if (name === 'Strikethrough') {
					const active = selectionOverlaps(state, node.from, node.to);
					const raw = doc.sliceString(node.from, node.to);
					if (raw.length >= 4 && raw.startsWith('~~') && raw.endsWith('~~')) {
						marks.push(
							Decoration.mark({ class: 'cm-md-strike' }).range(node.from + 2, node.to - 2)
						);
						if (!active) {
							addReplace(node.from, node.from + 2, Decoration.replace({}));
							addReplace(node.to - 2, node.to, Decoration.replace({}));
						} else {
							marks.push(Decoration.mark({ class: 'cm-md-syntax' }).range(node.from, node.from + 2));
							marks.push(Decoration.mark({ class: 'cm-md-syntax' }).range(node.to - 2, node.to));
						}
					}
					return;
				}

				// Inline Code (`code`)
				if (name === 'InlineCode') {
					const active = selectionOverlaps(state, node.from, node.to);
					const raw = doc.sliceString(node.from, node.to);
					const tickMatch = raw.match(/^(`+)/);
					const tickLen = tickMatch ? tickMatch[1].length : 1;
					if (raw.length > tickLen * 2 && raw.endsWith('`'.repeat(tickLen))) {
						marks.push(
							Decoration.mark({
								class: 'cm-md-inline-code',
								attributes: { spellcheck: 'false' }
							}).range(node.from + tickLen, node.to - tickLen)
						);
						if (!active) {
							addReplace(node.from, node.from + tickLen, Decoration.replace({}));
							addReplace(node.to - tickLen, node.to, Decoration.replace({}));
						} else {
							marks.push(
								Decoration.mark({ class: 'cm-md-syntax' }).range(node.from, node.from + tickLen)
							);
							marks.push(
								Decoration.mark({ class: 'cm-md-syntax' }).range(node.to - tickLen, node.to)
							);
						}
					}
					return;
				}

				// Links [label](url)
				if (name === 'Link') {
					const active = selectionOverlaps(state, node.from, node.to);
					const raw = doc.sliceString(node.from, node.to);
					const m = raw.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
					if (m) {
						const labelStart = node.from + 1;
						const labelEnd = labelStart + m[1].length;
						const url = m[2].trim();
						marks.push(
							Decoration.mark({
								class: 'cm-md-link',
								attributes: { 'data-href': url, title: `${url} (⌘/Ctrl+Click to open)` }
							}).range(labelStart, labelEnd)
						);
						if (!active) {
							addReplace(node.from, labelStart, Decoration.replace({}));
							addReplace(labelEnd, node.to, Decoration.replace({}));
						} else {
							marks.push(Decoration.mark({ class: 'cm-md-syntax' }).range(node.from, labelStart));
							marks.push(Decoration.mark({ class: 'cm-md-syntax' }).range(labelEnd, node.to));
						}
					}
					return;
				}
			}
		});
	}

	// Pass 2: Line-level points, 4-space indentation guides, and hanging wrap padding
	const visitedLines = new Set<number>();
	for (const { from, to } of view.visibleRanges) {
		const startLine = doc.lineAt(from).number;
		const endLine = doc.lineAt(to).number;

		for (let ln = startLine; ln <= endLine; ln++) {
			if (visitedLines.has(ln) || fencedLines.has(ln)) continue;
			visitedLines.add(ln);

			const line = doc.line(ln);
			const text = line.text;
			const indent = getIndentMetrics(text);
			const point = matchPointLine(text);

			const lineClasses: string[] = [];
			const lineAttrs: Record<string, string> = {};

			if (indent.levels > 0) {
				lineClasses.push('cm-md-indented');
				lineAttrs.style = `--indent-level: ${indent.levels}`;
				const indentEnd = line.from + indent.consumedChars;
				if (indentEnd < line.to) {
					addReplace(line.from, indentEnd, Decoration.replace({}));
				} else {
					addReplace(
						line.from,
						indentEnd,
						Decoration.replace({ widget: new EmptyIndentWidget() })
					);
				}
			}

			if (point) {
				lineClasses.push('cm-md-point');
				if (!lineAttrs.style) {
					lineAttrs.style = `--indent-level: ${indent.levels}`;
				}

				if (point.kind === 'task') {
					const taskMatch = text.match(/^([ \t]*)([-*+]\s+)(\[([ xX])\])(\s?)/);
					if (taskMatch) {
						const markerStart = line.from + taskMatch[1].length;
						const bracketPos = markerStart + taskMatch[2].length;
						const bracketEnd = bracketPos + taskMatch[3].length;
						const markerEnd = bracketEnd + taskMatch[5].length;
						const checked = taskMatch[4].toLowerCase() === 'x';

						lineClasses.push(checked ? 'cm-md-task cm-md-task-done' : 'cm-md-task');

						if (!selectionOverlaps(state, markerStart, bracketEnd)) {
							addReplace(
								markerStart,
								markerEnd,
								Decoration.replace({ widget: new CheckboxWidget(checked, bracketPos) })
							);
						} else {
							marks.push(Decoration.mark({ class: 'cm-md-syntax' }).range(markerStart, bracketEnd));
						}
					}
				} else if (point.kind === 'bullet') {
					lineClasses.push('cm-md-bullet-line');
					const markerStart = line.from + point.markerStart;
					const markerEnd = Math.min(markerStart + 2, line.from + point.contentStart);
					// Keep bullet rendered when cursor sits right after `- ` so new points look crisp immediately
					if (!selectionOverlaps(state, markerStart, markerStart + 1)) {
						addReplace(markerStart, markerEnd, Decoration.replace({ widget: new BulletWidget() }));
					} else {
						marks.push(Decoration.mark({ class: 'cm-md-syntax' }).range(markerStart, markerEnd));
					}
				} else if (point.kind === 'ordered') {
					lineClasses.push('cm-md-ordered-line');
					const markerStart = line.from + point.markerStart;
					const markerEnd = line.from + point.contentStart;
					marks.push(Decoration.mark({ class: 'cm-md-list-num' }).range(markerStart, markerEnd));
				}
			}

			if (lineClasses.length > 0) {
				addLineClass(line.from, lineClasses.join(' '), lineAttrs);
			}
		}
	}

	// Filter out any overlapping replace decorations (keep outer/first cleanly)
	replaces.sort((a, b) => a.from - b.from || b.to - a.to);
	const acceptedReplaces: Range<Decoration>[] = [];
	let lastEnd = -1;
	for (const r of replaces) {
		if (r.from >= lastEnd) {
			acceptedReplaces.push(r.deco.range(r.from, r.to));
			lastEnd = r.to;
		}
	}

	return Decoration.set([...marks, ...acceptedReplaces], true);
}

export const livePreviewPlugin = ViewPlugin.fromClass(
	class {
		decorations: DecorationSet;

		constructor(view: EditorView) {
			this.decorations = buildLivePreviewDecorations(view);
		}

		update(update: ViewUpdate) {
			if (update.docChanged || update.selectionSet || update.viewportChanged) {
				this.decorations = buildLivePreviewDecorations(update.view);
			}
		}
	},
	{
		decorations: (v) => v.decorations,
		eventHandlers: {
			mousedown(e) {
				if (!(e.metaKey || e.ctrlKey)) return false;
				const target = e.target;
				if (target instanceof HTMLElement) {
					const linkEl = target.closest('.cm-md-link') as HTMLElement | null;
					const href = linkEl?.dataset.href;
					if (href && /^(https?:\/\/|mailto:)/i.test(href)) {
						e.preventDefault();
						window.open(href, '_blank', 'noopener,noreferrer');
						return true;
					}
				}
				return false;
			}
		}
	}
);

function buildTextSelectionDecorations(view: EditorView): DecorationSet {
	const state = view.state;
	const doc = state.doc;
	const items: Range<Decoration>[] = [];
	const mark = Decoration.mark({ class: 'cm-text-selection' });

	for (const range of state.selection.ranges) {
		if (range.empty) continue;
		for (const visible of view.visibleRanges) {
			const clampedFrom = Math.max(range.from, visible.from);
			const clampedTo = Math.min(range.to, visible.to);
			if (clampedFrom >= clampedTo) continue;

			const startLine = doc.lineAt(clampedFrom).number;
			const endLine = doc.lineAt(clampedTo).number;
			for (let ln = startLine; ln <= endLine; ln++) {
				const line = doc.line(ln);
				const segFrom = Math.max(clampedFrom, line.from);
				const segTo = Math.min(clampedTo, line.to);
				if (segFrom < segTo) {
					items.push(mark.range(segFrom, segTo));
				}
			}
		}
	}

	return Decoration.set(items, true);
}

/** Highlights strictly the selected text characters (no full-line background bars or double highlight). */
export const textSelectionPlugin = ViewPlugin.fromClass(
	class {
		decorations: DecorationSet;

		constructor(view: EditorView) {
			this.decorations = buildTextSelectionDecorations(view);
		}

		update(update: ViewUpdate) {
			if (update.docChanged || update.selectionSet || update.viewportChanged) {
				this.decorations = buildTextSelectionDecorations(update.view);
			}
		}
	},
	{
		decorations: (v) => v.decorations
	}
);
