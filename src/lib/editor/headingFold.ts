import {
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
	gutter,
	type DecorationSet
} from '@codemirror/view';
import chevronRightSvg from '#lib/icons/chevron-right.svg?raw';

export interface HeadingInfo {
	headingIndex: number;
	level: number;
	lineNumber: number;
	lineFrom: number;
	lineTo: number;
	sectionEnd: number;
	hasContent: boolean;
}

/** Parse ATX headings in O(lines) while skipping lines inside fenced code blocks. */
export function scanDocumentHeadings(doc: EditorState['doc']): HeadingInfo[] {
	const rawHeadings: Array<{
		level: number;
		lineNumber: number;
		lineFrom: number;
		lineTo: number;
	}> = [];

	const lastNonEmptyUpTo = new Int32Array(doc.lines + 1);
	let lastNonEmpty = 0;
	let inFence = false;

	for (let ln = 1; ln <= doc.lines; ln++) {
		const line = doc.line(ln);
		const text = line.text;
		if (text.trim().length > 0) {
			lastNonEmpty = ln;
		}
		lastNonEmptyUpTo[ln] = lastNonEmpty;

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

	// Compute section end line for each heading in O(headings) using a monotonic stack
	const count = rawHeadings.length;
	const endLines = new Int32Array(count);
	const stack: number[] = [];

	for (let i = 0; i < count; i++) {
		const level = rawHeadings[i].level;
		while (stack.length > 0 && rawHeadings[stack[stack.length - 1]].level >= level) {
			const prevIdx = stack.pop()!;
			endLines[prevIdx] = rawHeadings[i].lineNumber - 1;
		}
		stack.push(i);
	}
	while (stack.length > 0) {
		endLines[stack.pop()!] = doc.lines;
	}

	return rawHeadings.map((h, idx) => {
		const endLineNum = endLines[idx];
		const hasContent = lastNonEmptyUpTo[endLineNum] > h.lineNumber;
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

function indexHeadingsByLineFrom(headings: HeadingInfo[]): Map<number, HeadingInfo> {
	const map = new Map<number, HeadingInfo>();
	for (const h of headings) {
		map.set(h.lineFrom, h);
	}
	return map;
}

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
	headingsByLineFrom: Map<number, HeadingInfo>;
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
			headingsByLineFrom: indexHeadingsByLineFrom(headings),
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
		const headingsByLineFrom = tr.docChanged
			? indexHeadingsByLineFrom(headings)
			: value.headingsByLineFrom;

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
			headingsByLineFrom,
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
		btn.innerHTML = chevronRightSvg;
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
				const heading = foldState.headingsByLineFrom.get(line.from);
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
