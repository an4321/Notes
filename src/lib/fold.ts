export const INDENT_SPACES = 4;

export interface IndentMetrics {
	/** Total visual columns of leading whitespace (space = 1, tab = 4). */
	columns: number;
	/** Full 4-column indentation levels. */
	levels: number;
	/** Number of leading characters consumed by `levels` full indent steps. */
	consumedChars: number;
}

export interface PointMatch {
	kind: 'bullet' | 'task' | 'ordered';
	indent: IndentMetrics;
	/** Character offset where the list marker starts (after all leading whitespace). */
	markerStart: number;
	/** Character offset immediately after the list marker + trailing whitespace. */
	contentStart: number;
}

export interface FoldableSection {
	foldId: string;
	kind: 'heading' | 'point';
	/** 0-based line index of the heading or parent point. */
	startLine: number;
	/** 0-based inclusive last line hidden when this section is collapsed. */
	endLine: number;
	/** Heading depth (1..6) for headings, or indent columns for points. */
	level: number;
	hasContent: boolean;
}

/** Measure leading indentation in columns (spaces = 1, tabs = 4) and full 4-column levels. */
export function getIndentMetrics(line: string): IndentMetrics {
	let columns = 0;
	let i = 0;
	while (i < line.length) {
		const ch = line[i];
		if (ch === ' ') {
			columns += 1;
			i += 1;
		} else if (ch === '\t') {
			columns += INDENT_SPACES;
			i += 1;
		} else {
			break;
		}
	}

	const levels = Math.floor(columns / INDENT_SPACES);
	if (levels === 0) {
		return { columns, levels: 0, consumedChars: 0 };
	}

	const targetCols = levels * INDENT_SPACES;
	let accCols = 0;
	let consumedChars = 0;
	while (consumedChars < i && accCols < targetCols) {
		accCols += line[consumedChars] === '\t' ? INDENT_SPACES : 1;
		consumedChars += 1;
	}

	return { columns, levels, consumedChars };
}

/** Match a bullet, task, or ordered list line with arbitrary leading indentation. */
export function matchPointLine(line: string): PointMatch | null {
	const taskMatch = line.match(/^([ \t]*)([-*+]\s+\[[ xX]\](?:\s+|$))/);
	if (taskMatch) {
		const ws = taskMatch[1];
		return {
			kind: 'task',
			indent: getIndentMetrics(ws),
			markerStart: ws.length,
			contentStart: taskMatch[0].length
		};
	}

	const bulletMatch = line.match(/^([ \t]*)([-*+]\s+)/);
	if (bulletMatch) {
		const ws = bulletMatch[1];
		return {
			kind: 'bullet',
			indent: getIndentMetrics(ws),
			markerStart: ws.length,
			contentStart: bulletMatch[0].length
		};
	}

	const orderedMatch = line.match(/^([ \t]*)(\d+\.\s+)/);
	if (orderedMatch) {
		const ws = orderedMatch[1];
		return {
			kind: 'ordered',
			indent: getIndentMetrics(ws),
			markerStart: ws.length,
			contentStart: orderedMatch[0].length
		};
	}

	return null;
}

/**
 * Scan a document's lines for both foldable ATX headings and foldable points
 * (list items with indented child lines underneath).
 *
 * Returns sections sorted by `startLine` ascending with deterministic `foldId`s
 * (`h:<headingIdx>` for headings, `p:<pointIdx>` for list points).
 */
export function scanFoldableSections(lines: readonly string[]): FoldableSection[] {
	const count = lines.length;
	if (count === 0) return [];

	const isFenceLine = new Uint8Array(count);
	const inFence = new Uint8Array(count);
	const isBlank = new Uint8Array(count);
	const indentCols = new Int32Array(count);
	const headingLevels = new Int8Array(count);
	const isPoint = new Uint8Array(count);

	let currentlyInFence = false;
	let fenceIndent = 0;

	for (let i = 0; i < count; i++) {
		const text = lines[i];
		const trimmed = text.trim();
		const metrics = getIndentMetrics(text);
		indentCols[i] = metrics.columns;

		if (trimmed.length === 0) {
			isBlank[i] = 1;
			if (currentlyInFence) inFence[i] = 1;
			continue;
		}

		if (/^[ \t]*```/.test(text)) {
			isFenceLine[i] = 1;
			if (!currentlyInFence) {
				currentlyInFence = true;
				fenceIndent = metrics.columns;
				inFence[i] = 1;
			} else {
				inFence[i] = 1;
				currentlyInFence = false;
			}
			// Keep opening fence indent for parent point ownership check
			indentCols[i] = fenceIndent;
			continue;
		}

		if (currentlyInFence) {
			inFence[i] = 1;
			continue;
		}

		const hMatch = text.match(/^(#{1,6})\s+/);
		if (hMatch) {
			headingLevels[i] = hMatch[1].length;
			continue;
		}

		if (matchPointLine(text)) {
			isPoint[i] = 1;
		}
	}

	// Precompute last non-empty line index up to each line (0-based, -1 if none)
	const lastNonEmptyUpTo = new Int32Array(count);
	let lastNonEmpty = -1;
	for (let i = 0; i < count; i++) {
		if (!isBlank[i]) lastNonEmpty = i;
		lastNonEmptyUpTo[i] = lastNonEmpty;
	}

	// 1. Collect headings and compute their section end lines in O(headings)
	const headingLines: number[] = [];
	for (let i = 0; i < count; i++) {
		if (headingLevels[i] > 0) headingLines.push(i);
	}

	const headingEndLines = new Int32Array(headingLines.length);
	const hStack: number[] = [];
	for (let idx = 0; idx < headingLines.length; idx++) {
		const lvl = headingLevels[headingLines[idx]];
		while (hStack.length > 0 && headingLevels[headingLines[hStack[hStack.length - 1]]] >= lvl) {
			const prev = hStack.pop()!;
			headingEndLines[prev] = headingLines[idx] - 1;
		}
		hStack.push(idx);
	}
	while (hStack.length > 0) {
		headingEndLines[hStack.pop()!] = count - 1;
	}

	const sections: FoldableSection[] = [];

	for (let idx = 0; idx < headingLines.length; idx++) {
		const startLine = headingLines[idx];
		const endLine = headingEndLines[idx];
		const hasContent = lastNonEmptyUpTo[endLine] > startLine;
		sections.push({
			foldId: `h:${idx}`,
			kind: 'heading',
			startLine,
			endLine: hasContent ? endLine : startLine,
			level: headingLevels[startLine],
			hasContent
		});
	}

	// 2. Collect points and compute their indented child ranges
	let pointCounter = 0;
	for (let i = 0; i < count; i++) {
		if (!isPoint[i]) continue;
		const foldId = `p:${pointCounter++}`;
		const baseIndent = indentCols[i];

		let lastChildLine = i;
		let j = i + 1;
		while (j < count) {
			if (isBlank[j]) {
				j++;
				continue;
			}
			// If we hit a fenced code block, either it is indented inside this point or it ends the point
			if (isFenceLine[j]) {
				if (indentCols[j] > baseIndent) {
					lastChildLine = j;
					j++;
					while (j < count && inFence[j] && !isFenceLine[j]) {
						if (!isBlank[j]) lastChildLine = j;
						j++;
					}
					if (j < count && isFenceLine[j]) {
						lastChildLine = j;
						j++;
					}
					continue;
				}
				break;
			}
			if (headingLevels[j] > 0) {
				break;
			}
			if (indentCols[j] > baseIndent) {
				lastChildLine = j;
				j++;
			} else {
				break;
			}
		}

		const hasContent = lastChildLine > i;
		sections.push({
			foldId,
			kind: 'point',
			startLine: i,
			endLine: lastChildLine,
			level: baseIndent,
			hasContent
		});
	}

	sections.sort((a, b) => a.startLine - b.startLine);
	return sections;
}

/**
 * Resolve the foldable heading or point directly on the given 0-based line.
 * Returns the section only if that line itself is a heading with content or a point with sub-items.
 */
export function findFoldTargetAtLine(
	sections: readonly FoldableSection[],
	lineIndex: number
): FoldableSection | null {
	for (const sec of sections) {
		if (sec.startLine === lineIndex) {
			return sec.hasContent ? sec : null;
		}
		if (sec.startLine > lineIndex) break;
	}
	return null;
}
