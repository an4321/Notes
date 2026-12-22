import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EditorSelection, EditorState, type Transaction } from '@codemirror/state';
import { indentLess, indentMore } from '@codemirror/commands';
import { indentUnit } from '@codemirror/language';
import type { EditorView } from '@codemirror/view';
import {
	findFoldTargetAtLine,
	getIndentMetrics,
	matchPointLine,
	scanFoldableSections
} from './fold.ts';
import { smartMarkdownBackspace, smartMarkdownEnter } from './editor/commands.ts';
import { renderMarkdown } from './markdown.ts';

function runCommand(
	doc: string,
	cursorPos: number,
	cmd: (view: EditorView) => boolean
): { handled: boolean; doc: string; cursor: number } {
	let state = EditorState.create({
		doc,
		selection: EditorSelection.cursor(cursorPos)
	});
	const fakeView = {
		get state() {
			return state;
		},
		dispatch(spec: Parameters<EditorState['update']>[0]) {
			state = state.update(spec).state;
		}
	} as unknown as EditorView;

	const handled = cmd(fakeView);
	return {
		handled,
		doc: state.doc.toString(),
		cursor: state.selection.main.head
	};
}

describe('getIndentMetrics', () => {
	it('measures 4-space indentation levels and tabs accurately', () => {
		assert.deepEqual(getIndentMetrics('- root'), { columns: 0, levels: 0, consumedChars: 0 });
		assert.deepEqual(getIndentMetrics('  - two spaces'), {
			columns: 2,
			levels: 0,
			consumedChars: 0
		});
		assert.deepEqual(getIndentMetrics('    - level 1'), {
			columns: 4,
			levels: 1,
			consumedChars: 4
		});
		assert.deepEqual(getIndentMetrics('        - level 2'), {
			columns: 8,
			levels: 2,
			consumedChars: 8
		});
		assert.deepEqual(getIndentMetrics('      - 6 spaces'), {
			columns: 6,
			levels: 1,
			consumedChars: 4
		});
		assert.deepEqual(getIndentMetrics('\t- tabbed'), {
			columns: 4,
			levels: 1,
			consumedChars: 1
		});
	});
});

describe('matchPointLine', () => {
	it('identifies bullets, tasks, and ordered list items at any indent level', () => {
		assert.equal(matchPointLine('- item')?.kind, 'bullet');
		assert.equal(matchPointLine('    - nested')?.indent.levels, 1);
		assert.equal(matchPointLine('        - [ ] subtask')?.kind, 'task');
		assert.equal(matchPointLine('    1. ordered')?.kind, 'ordered');
		assert.equal(matchPointLine('---'), null);
		assert.equal(matchPointLine('# Heading'), null);
		assert.equal(matchPointLine('plain text'), null);
	});
});

describe('scanFoldableSections', () => {
	it('finds both foldable headings and nested foldable points', () => {
		const lines = [
			'# Project',
			'- Phase 1',
			'    - Research',
			'        - Interviews',
			'        - Synthesis',
			'    - Prototype',
			'- Phase 2',
			'    - Build',
			'## Appendix',
			'- Leaf note'
		];

		const sections = scanFoldableSections(lines);
		const byId = new Map(sections.map((s) => [s.foldId, s]));

		// Heading # Project covers everything (## Appendix is level 2 > 1)
		assert.deepEqual(byId.get('h:0'), {
			foldId: 'h:0',
			kind: 'heading',
			startLine: 0,
			endLine: 9,
			level: 1,
			hasContent: true
		});

		// - Phase 1 (line 1) owns lines 2..5
		assert.deepEqual(byId.get('p:0'), {
			foldId: 'p:0',
			kind: 'point',
			startLine: 1,
			endLine: 5,
			level: 0,
			hasContent: true
		});

		//     - Research (line 2) owns lines 3..4
		assert.deepEqual(byId.get('p:1'), {
			foldId: 'p:1',
			kind: 'point',
			startLine: 2,
			endLine: 4,
			level: 4,
			hasContent: true
		});

		// Leaf points have hasContent: false
		assert.equal(byId.get('p:2')?.hasContent, false);
		assert.equal(byId.get('p:4')?.hasContent, false);

		// - Phase 2 (line 6) owns line 7 and stops before ## Appendix (line 8)
		assert.deepEqual(byId.get('p:5'), {
			foldId: 'p:5',
			kind: 'point',
			startLine: 6,
			endLine: 7,
			level: 0,
			hasContent: true
		});

		// ## Appendix (line 8) owns line 9
		assert.deepEqual(byId.get('h:1'), {
			foldId: 'h:1',
			kind: 'heading',
			startLine: 8,
			endLine: 9,
			level: 2,
			hasContent: true
		});
	});

	it('preserves trailing blank separators while folding internal blank lines and indented fences', () => {
		const lines = [
			'- Parent',
			'    - Child 1',
			'',
			'    ```ts',
			'    # not a heading',
			'    ```',
			'',
			'- Next sibling'
		];

		const sections = scanFoldableSections(lines);
		assert.equal(sections.filter((s) => s.kind === 'heading').length, 0);
		const parent = sections.find((s) => s.startLine === 0);
		assert.ok(parent);
		assert.equal(parent.hasContent, true);
		// Ends at closing ``` (line 5), leaving blank line 6 visible before - Next sibling (line 7)
		assert.equal(parent.endLine, 5);
	});

	it('resolves fold target strictly on the cursor line (headings and points with sub-points only)', () => {
		const lines = [
			'# Section',
			'- Parent',
			'    - Child',
			'        - Grandchild',
			'    - Sibling child',
			'- Top-level leaf'
		];
		const sections = scanFoldableSections(lines);

		// Directly on foldable heading / points with sub-points
		assert.equal(findFoldTargetAtLine(sections, 0)?.foldId, 'h:0');
		assert.equal(findFoldTargetAtLine(sections, 1)?.foldId, 'p:0');
		assert.equal(findFoldTargetAtLine(sections, 2)?.foldId, 'p:1');

		// On leaf points (no sub-points) -> null (does not fold parent)
		assert.equal(findFoldTargetAtLine(sections, 3), null);
		assert.equal(findFoldTargetAtLine(sections, 4), null);
		assert.equal(findFoldTargetAtLine(sections, 5), null);
	});
});

describe('smartMarkdownEnter & smartMarkdownBackspace', () => {
	it('continues 4-space indented points on Enter and outdents empty nested points step-by-step', () => {
		const cont = runCommand('    - Hello', 11, smartMarkdownEnter);
		assert.equal(cont.handled, true);
		assert.equal(cont.doc, '    - Hello\n    - ');
		assert.equal(cont.cursor, 18);

		// Pressing Enter on empty nested point outdents by 4 spaces
		const outdent = runCommand('        - ', 10, smartMarkdownEnter);
		assert.equal(outdent.handled, true);
		assert.equal(outdent.doc, '    - ');
		assert.equal(outdent.cursor, 6);

		// Pressing Enter on empty top-level point exits the list
		const exit = runCommand('- ', 2, smartMarkdownEnter);
		assert.equal(exit.handled, true);
		assert.equal(exit.doc, '');
		assert.equal(exit.cursor, 0);
	});

	it('outdents 4-space points on Backspace right after marker and removes top-level marker cleanly', () => {
		const outdent = runCommand('    - Hello', 6, smartMarkdownBackspace);
		assert.equal(outdent.handled, true);
		assert.equal(outdent.doc, '- Hello');
		assert.equal(outdent.cursor, 2);

		const unwrap = runCommand('- Hello', 2, smartMarkdownBackspace);
		assert.equal(unwrap.handled, true);
		assert.equal(unwrap.doc, 'Hello');
		assert.equal(unwrap.cursor, 0);
	});

	it('indents and outdents points by 4 spaces from anywhere on the line with indentUnit', () => {
		let state = EditorState.create({
			doc: '- Point text',
			selection: EditorSelection.cursor(12),
			extensions: [EditorState.tabSize.of(4), indentUnit.of('    ')]
		});
		const dispatch = (tr: Transaction) => {
			state = tr.state;
		};

		assert.equal(indentMore({ state, dispatch }), true);
		assert.equal(state.doc.toString(), '    - Point text');
		assert.equal(state.selection.main.head, 16);

		assert.equal(indentMore({ state, dispatch }), true);
		assert.equal(state.doc.toString(), '        - Point text');
		assert.equal(state.selection.main.head, 20);

		assert.equal(indentLess({ state, dispatch }), true);
		assert.equal(state.doc.toString(), '    - Point text');
		assert.equal(state.selection.main.head, 16);
	});
});

describe('renderMarkdown indented points', () => {
	it('preserves 4-space indentation levels for bullet, task, and ordered points', () => {
		const html = renderMarkdown('- Root\n    - Child\n        - Grandchild');
		assert.match(html, /class="point-item" data-indent="0" style="--indent-level:0"/);
		assert.match(
			html,
			/class="point-item md-indented-item" data-indent="1" style="--indent-level:1"/
		);
		assert.match(
			html,
			/class="point-item md-indented-item" data-indent="2" style="--indent-level:2"/
		);

		const taskHtml = renderMarkdown('    - [ ] Nested task');
		assert.match(
			taskHtml,
			/class="task-item md-indented-item" data-indent="1" style="--indent-level:1"/
		);
	});
});
