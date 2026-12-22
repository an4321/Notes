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
	WidgetType,
	gutter,
	type DecorationSet
} from '@codemirror/view';
import chevronRightSvg from '#lib/icons/chevron-right.svg?raw';
import { scanFoldableSections, type FoldableSection } from '#lib/fold.ts';

export interface FoldableLineInfo {
	foldId: string;
	kind: 'heading' | 'point';
	level: number;
	lineNumber: number;
	lineFrom: number;
	lineTo: number;
	sectionEnd: number;
	hasContent: boolean;
	startLine: number;
	endLine: number;
}

/** Scan a CodeMirror document for both foldable headings and foldable points. */
export function scanDocumentFoldables(doc: EditorState['doc']): FoldableLineInfo[] {
	const lines: string[] = new Array(doc.lines);
	for (let ln = 1; ln <= doc.lines; ln++) {
		lines[ln - 1] = doc.line(ln).text;
	}

	const sections: FoldableSection[] = scanFoldableSections(lines);
	return sections.map((sec) => {
		const startLine = doc.line(sec.startLine + 1);
		const endLine = sec.hasContent ? doc.line(sec.endLine + 1) : startLine;
		return {
			foldId: sec.foldId,
			kind: sec.kind,
			level: sec.level,
			lineNumber: startLine.number,
			lineFrom: startLine.from,
			lineTo: startLine.to,
			sectionEnd: sec.hasContent ? endLine.to : startLine.to,
			hasContent: sec.hasContent,
			startLine: sec.startLine,
			endLine: sec.endLine
		};
	});
}

function indexByLineFrom(items: FoldableLineInfo[]): Map<number, FoldableLineInfo> {
	const map = new Map<number, FoldableLineInfo>();
	for (const item of items) {
		map.set(item.lineFrom, item);
	}
	return map;
}

export const setCollapsedFoldsEffect = StateEffect.define<Set<string>>();
export const toggleFoldIdEffect = StateEffect.define<string>();

const foldToggleCallbackFacet = Facet.define<
	((ids: Set<string>) => void) | null,
	((ids: Set<string>) => void) | null
>({
	combine: (values) => values.find((v) => v !== null) ?? null
});

interface FoldState {
	collapsedIds: Set<string>;
	items: FoldableLineInfo[];
	itemsByLineFrom: Map<number, FoldableLineInfo>;
	decorations: DecorationSet;
}

function setsEqual(a: Set<string>, b: Set<string>): boolean {
	if (a.size !== b.size) return false;
	for (const v of a) {
		if (!b.has(v)) return false;
	}
	return true;
}

class FoldEllipsisWidget extends WidgetType {
	foldId: string;

	constructor(foldId: string) {
		super();
		this.foldId = foldId;
	}

	eq(other: FoldEllipsisWidget): boolean {
		return this.foldId === other.foldId;
	}

	toDOM(view: EditorView): HTMLElement {
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.className = 'cm-fold-ellipsis';
		btn.textContent = '···';
		btn.setAttribute('aria-label', 'Expand folded content');
		btn.onmousedown = (e) => {
			e.preventDefault();
			e.stopPropagation();
			view.dispatch({ effects: toggleFoldIdEffect.of(this.foldId) });
			const cb = view.state.facet(foldToggleCallbackFacet);
			if (cb) {
				const after = view.state.field(headingFoldField).collapsedIds;
				cb(after);
			}
		};
		return btn;
	}

	ignoreEvent(): boolean {
		return true;
	}
}

function buildFoldDecorations(
	items: FoldableLineInfo[],
	collapsedIds: Set<string>
): DecorationSet {
	const decos: Range<Decoration>[] = [];
	let hiddenUntil = -1;

	for (const item of items) {
		if (item.lineFrom <= hiddenUntil) continue;
		if (item.hasContent && collapsedIds.has(item.foldId) && item.sectionEnd > item.lineTo) {
			decos.push(
				Decoration.replace({
					widget: new FoldEllipsisWidget(item.foldId)
				}).range(item.lineTo, item.sectionEnd)
			);
			hiddenUntil = item.sectionEnd;
		}
	}

	return Decoration.set(decos, true);
}

export const headingFoldField = StateField.define<FoldState>({
	create(state) {
		const items = scanDocumentFoldables(state.doc);
		const collapsedIds = new Set<string>();
		return {
			collapsedIds,
			items,
			itemsByLineFrom: indexByLineFrom(items),
			decorations: Decoration.none
		};
	},
	update(value, tr) {
		let collapsedIds = value.collapsedIds;
		let changed = false;

		for (const eff of tr.effects) {
			if (eff.is(setCollapsedFoldsEffect)) {
				if (!setsEqual(collapsedIds, eff.value)) {
					collapsedIds = new Set(eff.value);
					changed = true;
				}
			} else if (eff.is(toggleFoldIdEffect)) {
				const next = new Set(collapsedIds);
				if (next.has(eff.value)) {
					next.delete(eff.value);
				} else {
					next.add(eff.value);
				}
				collapsedIds = next;
				changed = true;
			}
		}

		const items = tr.docChanged ? scanDocumentFoldables(tr.state.doc) : value.items;
		const itemsByLineFrom = tr.docChanged ? indexByLineFrom(items) : value.itemsByLineFrom;

		// Remap collapsed fold IDs through document edits so inserting/deleting lines above keeps folds attached
		if (tr.docChanged && collapsedIds.size > 0) {
			const remapped = new Set<string>();
			for (const oldItem of value.items) {
				if (!collapsedIds.has(oldItem.foldId)) continue;
				const mappedPos = tr.changes.mapPos(oldItem.lineFrom, 1);
				const mappedLineFrom = tr.state.doc.lineAt(mappedPos).from;
				const matched = itemsByLineFrom.get(mappedLineFrom);
				if (matched && matched.kind === oldItem.kind && matched.hasContent) {
					remapped.add(matched.foldId);
				}
			}
			// Preserve any fold IDs that weren't present in old items (e.g., set in same transaction)
			for (const id of collapsedIds) {
				if (!value.items.some((it) => it.foldId === id)) {
					remapped.add(id);
				}
			}

			// Auto-unfold if cursor/edit landed inside a collapsed range
			const head = tr.state.selection.main.head;
			for (const item of items) {
				if (remapped.has(item.foldId) && head > item.lineTo && head <= item.sectionEnd) {
					remapped.delete(item.foldId);
				}
			}

			if (!setsEqual(collapsedIds, remapped)) {
				collapsedIds = remapped;
				changed = true;
			}
		}

		if (!changed && !tr.docChanged) return value;

		return {
			collapsedIds,
			items,
			itemsByLineFrom,
			decorations: buildFoldDecorations(items, collapsedIds)
		};
	},
	provide: (f) => EditorView.decorations.from(f, (v) => v.decorations)
});

class FoldGutterMarker extends GutterMarker {
	foldId: string;
	kind: 'heading' | 'point';
	collapsed: boolean;

	constructor(foldId: string, kind: 'heading' | 'point', collapsed: boolean) {
		super();
		this.foldId = foldId;
		this.kind = kind;
		this.collapsed = collapsed;
	}

	eq(other: FoldGutterMarker): boolean {
		return (
			this.foldId === other.foldId &&
			this.kind === other.kind &&
			this.collapsed === other.collapsed
		);
	}

	toDOM(view: EditorView): HTMLElement {
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.className = `cm-heading-fold-btn${this.kind === 'point' ? ' is-point' : ''}${this.collapsed ? ' is-collapsed' : ''}`;
		const noun = this.kind === 'point' ? 'point' : 'section';
		btn.setAttribute('aria-label', this.collapsed ? `Expand ${noun}` : `Collapse ${noun}`);
		btn.setAttribute('aria-expanded', String(!this.collapsed));
		btn.innerHTML = chevronRightSvg;
		btn.onmousedown = (e) => {
			e.preventDefault();
			e.stopPropagation();
			view.dispatch({ effects: toggleFoldIdEffect.of(this.foldId) });
			const cb = view.state.facet(foldToggleCallbackFacet);
			if (cb) {
				const after = view.state.field(headingFoldField).collapsedIds;
				cb(after);
			}
		};
		return btn;
	}
}

/** Toggle folding for the heading or foldable point directly on the cursor's current line. */
export function toggleFoldAtCursor(view: EditorView): boolean {
	const foldState = view.state.field(headingFoldField, false);
	if (!foldState) return false;

	const cursorLine = view.state.doc.lineAt(view.state.selection.main.head);
	const target = foldState.itemsByLineFrom.get(cursorLine.from);
	if (!target || !target.hasContent) return false;

	view.dispatch({
		effects: toggleFoldIdEffect.of(target.foldId)
	});

	const cb = view.state.facet(foldToggleCallbackFacet);
	if (cb) {
		cb(view.state.field(headingFoldField).collapsedIds);
	}
	return true;
}

export function headingFoldExtension(
	onCollapsedChange?: (ids: Set<string>) => void
): Extension {
	return [
		foldToggleCallbackFacet.of(onCollapsedChange ?? null),
		headingFoldField,
		EditorView.updateListener.of((update) => {
			if (!onCollapsedChange) return;
			const prev = update.startState.field(headingFoldField).collapsedIds;
			const next = update.state.field(headingFoldField).collapsedIds;
			const fromExternalSync = update.transactions.some((tr) =>
				tr.effects.some((e) => e.is(setCollapsedFoldsEffect))
			);
			const fromManualToggle = update.transactions.some((tr) =>
				tr.effects.some((e) => e.is(toggleFoldIdEffect))
			);
			// Notify when doc edits remapped or auto-unfolded collapsed IDs
			if (!fromExternalSync && !fromManualToggle && !setsEqual(prev, next)) {
				onCollapsedChange(next);
			}
		}),
		gutter({
			class: 'cm-heading-fold-gutter',
			lineMarker(view, line) {
				const foldState = view.state.field(headingFoldField);
				const item = foldState.itemsByLineFrom.get(line.from);
				if (!item || !item.hasContent) return null;
				return new FoldGutterMarker(
					item.foldId,
					item.kind,
					foldState.collapsedIds.has(item.foldId)
				);
			},
			lineMarkerChange(update) {
				return (
					update.docChanged ||
					update.transactions.some((tr) =>
						tr.effects.some(
							(e) => e.is(setCollapsedFoldsEffect) || e.is(toggleFoldIdEffect)
						)
					)
				);
			}
		})
	];
}
