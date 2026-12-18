import {
	EditorSelection,
	Facet,
	StateEffect,
	StateField,
	type EditorState,
	type Extension,
	type Range
} from '@codemirror/state';
import {
	Decoration,
	EditorView,
	GutterMarker,
	ViewPlugin,
	WidgetType,
	gutter,
	type DecorationSet,
	type ViewUpdate
} from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import type { FormatAction } from '#lib/markdown.ts';

export interface HeadingInfo {
	headingIndex: number;
	level: number;
	lineNumber: number;
	lineFrom: number;
	lineTo: number;
	sectionEnd: number;
	hasContent: boolean;
}

/** Parse ATX headings while skipping lines inside fenced code blocks. */
export function scanDocumentHeadings(doc: EditorState['doc']): HeadingInfo[] {
	const rawHeadings: Array<{
		level: number;
		lineNumber: number;
		lineFrom: number;
		lineTo: number;
	}> = [];

	let inFence = false;
	for (let ln = 1; ln <= doc.lines; ln++) {
		const line = doc.line(ln);
		const text = line.text;
		if (/^```/.test(text.trimStart())) {
			inFence = !inFence;
			continue;
		}
		if (inFence) continue;

		const match = text.match(/^(#{1,6})\s+/);
		if (match) {
			rawHeadings.push({
				level: match[1].length,
				lineNumber: ln,
				lineFrom: line.from,
				lineTo: line.to
			});
		}
	}

	return rawHeadings.map((h, idx) => {
		let endLineNum = doc.lines;
		for (let j = idx + 1; j < rawHeadings.length; j++) {
			if (rawHeadings[j].level <= h.level) {
				endLineNum = rawHeadings[j].lineNumber - 1;
				break;
			}
		}

		// Trim trailing blank lines from the collapsed section so spacing before next heading stays clean
		let lastNonEmptyLine = h.lineNumber;
		for (let ln = h.lineNumber + 1; ln <= endLineNum; ln++) {
			if (doc.line(ln).text.trim().length > 0) {
				lastNonEmptyLine = ln;
			}
		}

		const hasContent = lastNonEmptyLine > h.lineNumber;
		const sectionEnd = hasContent ? doc.line(endLineNum).to : h.lineTo;

		return {
			headingIndex: idx,
			level: h.level,
			lineNumber: h.lineNumber,
			lineFrom: h.lineFrom,
			lineTo: h.lineTo,
			sectionEnd,
			hasContent
		};
	});
}

// --- Heading Collapse StateField & Gutter ---

export const setCollapsedHeadingsEffect = StateEffect.define<Set<number>>();
export const toggleHeadingIndexEffect = StateEffect.define<number>();

const headingToggleCallbackFacet = Facet.define<
	((indices: Set<number>) => void) | null,
	((indices: Set<number>) => void) | null
>({
	combine: (values) => values.find((v) => v !== null) ?? null
});

interface HeadingFoldState {
	collapsedIndices: Set<number>;
	headings: HeadingInfo[];
	decorations: DecorationSet;
}

function buildFoldDecorations(
	headings: HeadingInfo[],
	collapsedIndices: Set<number>
): DecorationSet {
	const items: Range<Decoration>[] = [];
	let hiddenUntil = -1;

	for (const h of headings) {
		if (h.lineFrom <= hiddenUntil) continue;
		if (h.hasContent && collapsedIndices.has(h.headingIndex) && h.sectionEnd > h.lineTo) {
			items.push(Decoration.replace({}).range(h.lineTo, h.sectionEnd));
			hiddenUntil = h.sectionEnd;
		}
	}

	return Decoration.set(items, true);
}

export const headingFoldField = StateField.define<HeadingFoldState>({
	create(state) {
		const headings = scanDocumentHeadings(state.doc);
		const collapsedIndices = new Set<number>();
		return {
			collapsedIndices,
			headings,
			decorations: Decoration.none
		};
	},
	update(value, tr) {
		let collapsedIndices = value.collapsedIndices;
		let changed = false;

		for (const eff of tr.effects) {
			if (eff.is(setCollapsedHeadingsEffect)) {
				collapsedIndices = new Set(eff.value);
				changed = true;
			} else if (eff.is(toggleHeadingIndexEffect)) {
				const next = new Set(collapsedIndices);
				if (next.has(eff.value)) {
					next.delete(eff.value);
				} else {
					next.add(eff.value);
				}
				collapsedIndices = next;
				changed = true;
			}
		}

		const headings = tr.docChanged ? scanDocumentHeadings(tr.state.doc) : value.headings;

		// If the user pressed Enter/typed right inside a collapsed section, auto-unfold that heading
		if (tr.docChanged && collapsedIndices.size > 0) {
			const head = tr.state.selection.main.head;
			let autoUnfolded = false;
			const next = new Set(collapsedIndices);
			for (const h of headings) {
				if (next.has(h.headingIndex) && head > h.lineTo && head <= h.sectionEnd) {
					next.delete(h.headingIndex);
					autoUnfolded = true;
				}
			}
			if (autoUnfolded) {
				collapsedIndices = next;
				changed = true;
			}
		}

		if (!changed && !tr.docChanged) return value;

		return {
			collapsedIndices,
			headings,
			decorations: buildFoldDecorations(headings, collapsedIndices)
		};
	},
	provide: (f) => EditorView.decorations.from(f, (v) => v.decorations)
});

class HeadingFoldMarker extends GutterMarker {
	headingIndex: number;
	collapsed: boolean;

	constructor(headingIndex: number, collapsed: boolean) {
		super();
		this.headingIndex = headingIndex;
		this.collapsed = collapsed;
	}

	eq(other: HeadingFoldMarker): boolean {
		return this.headingIndex === other.headingIndex && this.collapsed === other.collapsed;
	}

	toDOM(view: EditorView): HTMLElement {
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.className = `cm-heading-fold-btn${this.collapsed ? ' is-collapsed' : ''}`;
		btn.setAttribute('aria-label', this.collapsed ? 'Expand section' : 'Collapse section');
		btn.setAttribute('aria-expanded', String(!this.collapsed));
		btn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>`;
		btn.onmousedown = (e) => {
			e.preventDefault();
			e.stopPropagation();
			view.dispatch({ effects: toggleHeadingIndexEffect.of(this.headingIndex) });
			const cb = view.state.facet(headingToggleCallbackFacet);
			if (cb) {
				const after = view.state.field(headingFoldField).collapsedIndices;
				cb(after);
			}
		};
		return btn;
	}
}

export function headingFoldExtension(
	onCollapsedChange?: (indices: Set<number>) => void
): Extension {
	return [
		headingToggleCallbackFacet.of(onCollapsedChange ?? null),
		headingFoldField,
		gutter({
			class: 'cm-heading-fold-gutter',
			lineMarker(view, line) {
				const foldState = view.state.field(headingFoldField);
				const heading = foldState.headings.find((h) => h.lineFrom === line.from);
				if (!heading || !heading.hasContent) return null;
				return new HeadingFoldMarker(
					heading.headingIndex,
					foldState.collapsedIndices.has(heading.headingIndex)
				);
			},
			lineMarkerChange(update) {
				return (
					update.docChanged ||
					update.transactions.some((tr) =>
						tr.effects.some(
							(e) => e.is(setCollapsedHeadingsEffect) || e.is(toggleHeadingIndexEffect)
						)
					)
				);
			}
		})
	];
}

// --- Obsidian-Style Inline Live Preview Widgets ---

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
		span.textContent = '•';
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

	const addLineClass = (lineFrom: number, cls: string) => {
		const key = `${lineFrom}:${cls}`;
		if (styledLines.has(key)) return;
		styledLines.add(key);
		marks.push(Decoration.line({ attributes: { class: cls } }).range(lineFrom));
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
						const line = doc.line(ln);
						let cls = 'cm-md-codeblock';
						if (ln === startLine) cls += ' cm-md-codeblock-start';
						if (ln === endLine) cls += ' cm-md-codeblock-end';
						addLineClass(line.from, cls);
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

				// Task List Item (- [ ] / - [x])
				if (name === 'Task') {
					const line = doc.lineAt(node.from);
					const taskMatch = line.text.match(/^(\s*)([-*+]\s+)(\[([ xX])\])(\s?)/);
					if (taskMatch) {
						const indentLen = taskMatch[1].length;
						const markerStart = line.from + indentLen;
						const bracketPos = markerStart + taskMatch[2].length;
						const markerEnd = bracketPos + taskMatch[3].length;
						const checked = taskMatch[4].toLowerCase() === 'x';

						addLineClass(line.from, checked ? 'cm-md-task cm-md-task-done' : 'cm-md-task');

						if (!selectionOverlaps(state, markerStart, markerEnd)) {
							addReplace(
								markerStart,
								markerEnd,
								Decoration.replace({ widget: new CheckboxWidget(checked, bracketPos) })
							);
						} else {
							marks.push(Decoration.mark({ class: 'cm-md-syntax' }).range(markerStart, markerEnd));
						}
					}
					return;
				}

				// Bullet list mark (- / * / +) — skip if this line is a Task item
				if (name === 'ListMark') {
					const line = doc.lineAt(node.from);
					if (/^\s*[-*+]\s+\[[ xX]\]/.test(line.text)) return;
					const rawMark = doc.sliceString(node.from, node.to);
					if (/^[-*+]$/.test(rawMark)) {
						if (!selectionOverlaps(state, node.from, node.to + 1)) {
							addReplace(node.from, node.to, Decoration.replace({ widget: new BulletWidget() }));
						} else {
							marks.push(Decoration.mark({ class: 'cm-md-syntax' }).range(node.from, node.to));
						}
					} else {
						marks.push(Decoration.mark({ class: 'cm-md-list-num' }).range(node.from, node.to));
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
							Decoration.mark({ class: 'cm-md-inline-code' }).range(
								node.from + tickLen,
								node.to - tickLen
							)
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
			mousedown(e, view) {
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

function buildTextSelectionDecorations(state: EditorState): DecorationSet {
	const items: Range<Decoration>[] = [];
	const doc = state.doc;
	const mark = Decoration.mark({ class: 'cm-text-selection' });

	for (const range of state.selection.ranges) {
		if (range.empty) continue;
		const startLine = doc.lineAt(range.from).number;
		const endLine = doc.lineAt(range.to).number;
		for (let ln = startLine; ln <= endLine; ln++) {
			const line = doc.line(ln);
			const segFrom = Math.max(range.from, line.from);
			const segTo = Math.min(range.to, line.to);
			if (segFrom < segTo) {
				items.push(mark.range(segFrom, segTo));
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
			this.decorations = buildTextSelectionDecorations(view.state);
		}

		update(update: ViewUpdate) {
			if (update.docChanged || update.selectionSet) {
				this.decorations = buildTextSelectionDecorations(update.state);
			}
		}
	},
	{
		decorations: (v) => v.decorations
	}
);

// --- Smart Enter continuation for checklists & lists inside CM6 ---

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

// --- Multi-Line Aware Formatting Commands for Toolbar & Shortcuts ---

export function applyEditorFormat(view: EditorView, action: FormatAction) {
	const state = view.state;
	const doc = state.doc;
	const sel = state.selection.main;
	const from = sel.from;
	const to = sel.to;
	const selected = doc.sliceString(from, to);

	const wrapInline = (prefix: string, suffix: string, placeholder: string) => {
		// Unwrap if already wrapped
		if (
			selected.startsWith(prefix) &&
			selected.endsWith(suffix) &&
			selected.length >= prefix.length + suffix.length
		) {
			const inner = selected.slice(prefix.length, selected.length - suffix.length);
			view.dispatch({
				changes: { from, to, insert: inner },
				selection: EditorSelection.range(from, from + inner.length)
			});
			view.focus();
			return;
		}

		const inner = selected || placeholder;
		const insert = `${prefix}${inner}${suffix}`;
		view.dispatch({
			changes: { from, to, insert },
			selection: EditorSelection.range(from + prefix.length, from + prefix.length + inner.length)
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
		view.dispatch({
			changes: { from: blockFrom, to: blockTo, insert },
			selection: EditorSelection.range(blockFrom, blockFrom + insert.length)
		});
		view.focus();
	};

	switch (action) {
		case 'bold':
			wrapInline('**', '**', 'bold text');
			return;
		case 'italic':
			wrapInline('*', '*', 'italic text');
			return;
		case 'strike':
			wrapInline('~~', '~~', 'strikethrough');
			return;
		case 'code':
			wrapInline('`', '`', 'code');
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
			view.dispatch({
				changes: { from: blockFrom, to: blockTo, insert },
				selection: EditorSelection.range(blockFrom, blockFrom + insert.length)
			});
			view.focus();
			return;
		}
		case 'codeblock': {
			const inner = selected || '// code here';
			const line = doc.lineAt(from);
			const needsLeadingNewline = from > line.from;
			const prefix = needsLeadingNewline ? '\n```\n' : '```\n';
			const suffix = '\n```\n';
			const insert = `${prefix}${inner}${suffix}`;
			view.dispatch({
				changes: { from, to, insert },
				selection: EditorSelection.range(from + prefix.length, from + prefix.length + inner.length)
			});
			view.focus();
			return;
		}
		case 'link': {
			const label = selected || 'link text';
			const insert = `[${label}](https://)`;
			const urlStart = from + label.length + 3;
			view.dispatch({
				changes: { from, to, insert },
				selection: EditorSelection.range(urlStart, urlStart + 'https://'.length)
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
				selection: EditorSelection.range(from + prefix.length + 2, from + prefix.length + 10)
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
