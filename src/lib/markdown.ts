import { getIndentMetrics } from './fold.ts';

function escapeHtml(raw: string): string {
	return raw
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function sanitizeUrl(url: string): string | null {
	const trimmed = url.trim();
	if (!trimmed) return null;
	if (
		trimmed.startsWith('http://') ||
		trimmed.startsWith('https://') ||
		trimmed.startsWith('mailto:') ||
		trimmed.startsWith('/') ||
		trimmed.startsWith('#')
	) {
		return escapeHtml(trimmed);
	}
	return null;
}

function formatInlineStyles(escapedText: string): string {
	let work = escapedText;
	// Bold + Italic
	work = work.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
	// Bold
	work = work.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
	work = work.replace(/__([^_]+)__/g, '<strong>$1</strong>');
	// Italic
	work = work.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
	work = work.replace(/(^|[^_\w])_([^_\n]+)_(?![_\w])/g, '$1<em>$2</em>');
	// Strikethrough
	work = work.replace(/~~([^~]+)~~/g, '<del>$1</del>');
	// Highlight ==text==
	work = work.replace(
		/==([^=]+)==/g,
		'<mark class="rounded bg-[var(--notes-accent-soft)] px-1 text-inherit">$1</mark>'
	);
	return work;
}

function makeSentinel(text: string): string {
	let sentinel = '\u0000MP';
	while (text.includes(sentinel)) {
		sentinel += 'X';
	}
	return sentinel;
}

function parseInline(text: string): string {
	const sentinel = makeSentinel(text);
	const codeSpans: string[] = [];
	const inlineHtmlTokens: string[] = [];

	// 1. Extract inline code spans first so inner markdown characters aren't processed
	let work = text.replace(/`([^`\n]+)`/g, (_match, code: string) => {
		const token = `${sentinel}C${codeSpans.length}${sentinel}`;
		codeSpans.push(`<code>${escapeHtml(code)}</code>`);
		return token;
	});

	// 2. Extract images ![alt](url) before escaping/styling so URLs aren't double-escaped or corrupted
	work = work.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (rawMatch, alt: string, url: string) => {
		const safe = sanitizeUrl(url);
		if (!safe) return rawMatch;
		const token = `${sentinel}H${inlineHtmlTokens.length}${sentinel}`;
		inlineHtmlTokens.push(`<img src="${safe}" alt="${escapeHtml(alt)}" loading="lazy" />`);
		return token;
	});

	// 3. Extract links [label](url) before escaping/styling so URLs with _, *, & stay intact
	work = work.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, url: string) => {
		const safe = sanitizeUrl(url);
		const formattedLabel = formatInlineStyles(escapeHtml(label));
		const token = `${sentinel}H${inlineHtmlTokens.length}${sentinel}`;
		if (!safe) {
			inlineHtmlTokens.push(formattedLabel);
		} else {
			const external = safe.startsWith('http://') || safe.startsWith('https://');
			const attrs = external ? ' target="_blank" rel="noopener noreferrer"' : '';
			inlineHtmlTokens.push(`<a href="${safe}"${attrs}>${formattedLabel}</a>`);
		}
		return token;
	});

	// 4. Escape remaining plain text and apply inline styles
	work = formatInlineStyles(escapeHtml(work));

	// 5. Restore protected link/image HTML tokens, then inline code spans
	const htmlTokenRe = new RegExp(`${sentinel}H(\\d+)${sentinel}`, 'g');
	work = work.replace(htmlTokenRe, (_m, idx: string) => inlineHtmlTokens[Number(idx)] ?? '');

	const codeTokenRe = new RegExp(`${sentinel}C(\\d+)${sentinel}`, 'g');
	work = work.replace(codeTokenRe, (_m, idx: string) => codeSpans[Number(idx)] ?? '');

	return work;
}

function isTableSeparator(line: string): boolean {
	return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
}

function splitTableRow(line: string): string[] {
	const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
	return trimmed.split('|').map((cell) => cell.trim());
}

export function renderMarkdown(source: string): string {
	if (!source.trim()) {
		return '<p class="text-[var(--notes-text-muted)] italic">Start writing in Markdown…</p>';
	}

	const lines = source.replace(/\r\n/g, '\n').split('\n');
	const out: string[] = [];
	let i = 0;

	while (i < lines.length) {
		const line = lines[i];

		// Blank line
		if (!line.trim()) {
			i++;
			continue;
		}

		// Fenced code block ```
		const fenceMatch = line.match(/^```([\w-]*)\s*$/);
		if (fenceMatch) {
			const lang = escapeHtml(fenceMatch[1] ?? '');
			const codeLines: string[] = [];
			i++;
			while (i < lines.length && !/^```\s*$/.test(lines[i])) {
				codeLines.push(lines[i]);
				i++;
			}
			if (i < lines.length) i++; // consume closing ```
			const langAttr = lang ? ` class="language-${lang}"` : '';
			out.push(`<pre><code${langAttr}>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
			continue;
		}

		// Horizontal rule
		if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
			out.push('<hr />');
			i++;
			continue;
		}

		// Heading # .. ######
		const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
		if (headingMatch) {
			const level = headingMatch[1].length;
			out.push(`<h${level}>${parseInline(headingMatch[2].trim())}</h${level}>`);
			i++;
			continue;
		}

		// Table (header + separator)
		if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
			const headers = splitTableRow(line);
			const aligns = splitTableRow(lines[i + 1]).map((cell) => {
				const left = cell.startsWith(':');
				const right = cell.endsWith(':');
				if (left && right) return 'center';
				if (right) return 'right';
				return 'left';
			});
			i += 2;
			const rows: string[][] = [];
			while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
				rows.push(splitTableRow(lines[i]));
				i++;
			}
			const thead = `<thead><tr>${headers
				.map((h, idx) => `<th style="text-align:${aligns[idx] ?? 'left'}">${parseInline(h)}</th>`)
				.join('')}</tr></thead>`;
			const tbody = rows.length
				? `<tbody>${rows
						.map(
							(row) =>
								`<tr>${headers
									.map(
										(_, idx) =>
											`<td style="text-align:${aligns[idx] ?? 'left'}">${parseInline(row[idx] ?? '')}</td>`
									)
									.join('')}</tr>`
						)
						.join('')}</tbody>`
				: '';
			out.push(`<table>${thead}${tbody}</table>`);
			continue;
		}

		// Blockquote
		if (/^\s*>\s?/.test(line)) {
			const quoteLines: string[] = [];
			while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
				quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
				i++;
			}
			out.push(`<blockquote><p>${quoteLines.map(parseInline).join('<br />')}</p></blockquote>`);
			continue;
		}

		// Task list (- [ ] / - [x])
		if (/^\s*[-*+]\s+\[([ xX])\]\s*(.*)$/.test(line)) {
			const items: string[] = [];
			while (i < lines.length) {
				const m = lines[i].match(/^\s*[-*+]\s+\[([ xX])\]\s*(.*)$/);
				if (!m) break;
				const indentLevel = getIndentMetrics(lines[i]).levels;
				const checked = m[1].toLowerCase() === 'x';
				const content = parseInline(m[2]);
				const indentCls = indentLevel > 0 ? ' md-indented-item' : '';
				items.push(
					`<li class="task-item${checked ? ' is-checked' : ''}${indentCls}" data-indent="${indentLevel}" style="--indent-level:${indentLevel}"><input type="checkbox" data-line-index="${i}"${checked ? ' checked' : ''} aria-label="Toggle task item" /><span>${content}</span></li>`
				);
				i++;
			}
			out.push(`<ul class="task-list">${items.join('')}</ul>`);
			continue;
		}

		// Unordered list
		if (/^\s*[-*+]\s+/.test(line)) {
			const items: string[] = [];
			while (
				i < lines.length &&
				/^\s*[-*+]\s+/.test(lines[i]) &&
				!/^\s*[-*+]\s+\[([ xX])\]\s*/.test(lines[i])
			) {
				const indentLevel = getIndentMetrics(lines[i]).levels;
				const content = lines[i].replace(/^\s*[-*+]\s+/, '');
				const indentCls = indentLevel > 0 ? ' md-indented-item' : '';
				items.push(
					`<li class="point-item${indentCls}" data-indent="${indentLevel}" style="--indent-level:${indentLevel}">${parseInline(content)}</li>`
				);
				i++;
			}
			out.push(`<ul class="point-list">${items.join('')}</ul>`);
			continue;
		}

		// Ordered list
		if (/^\s*\d+\.\s+/.test(line)) {
			const startMatch = line.match(/^\s*(\d+)\.\s+/);
			const startNum = startMatch ? Number(startMatch[1]) : 1;
			const items: string[] = [];
			while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
				const m = lines[i].match(/^\s*(\d+)\.\s+(.*)$/);
				if (!m) break;
				const indentLevel = getIndentMetrics(lines[i]).levels;
				const indentCls = indentLevel > 0 ? ' md-indented-item' : '';
				items.push(
					`<li class="ordered-point-item${indentCls}" data-indent="${indentLevel}" style="--indent-level:${indentLevel}"><span class="ordered-point-num">${m[1]}. </span>${parseInline(m[2])}</li>`
				);
				i++;
			}
			const startAttr = startNum > 1 ? ` start="${startNum}"` : '';
			out.push(`<ol class="ordered-point-list"${startAttr}>${items.join('')}</ol>`);
			continue;
		}

		// Paragraph (collect consecutive non-block lines)
		const paraLines: string[] = [];
		while (
			i < lines.length &&
			lines[i].trim() &&
			!/^```/.test(lines[i]) &&
			!/^#{1,6}\s+/.test(lines[i]) &&
			!/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(lines[i]) &&
			!/^\s*>\s?/.test(lines[i]) &&
			!/^\s*[-*+]\s+/.test(lines[i]) &&
			!/^\s*\d+\.\s+/.test(lines[i]) &&
			!(lines[i].includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
		) {
			paraLines.push(lines[i]);
			i++;
		}
		out.push(`<p>${paraLines.map(parseInline).join('<br />')}</p>`);
	}

	return out.join('\n');
}

export function toggleTaskLine(source: string, lineIndex: number): string {
	const lines = source.replace(/\r\n/g, '\n').split('\n');
	if (lineIndex < 0 || lineIndex >= lines.length) return source;
	const target = lines[lineIndex];
	const match = target.match(/^(\s*[-*+]\s+\[)([ xX])(\]\s*.*)$/);
	if (!match) return source;
	const nextChar = match[2].toLowerCase() === 'x' ? ' ' : 'x';
	lines[lineIndex] = `${match[1]}${nextChar}${match[3]}`;
	return lines.join('\n');
}

export function stripMarkdown(source: string): string {
	return source
		.replace(/```[\s\S]*?```/g, ' ')
		.replace(/`([^`]+)`/g, '$1')
		.replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
		.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
		.replace(/^\s*#{1,6}\s+/gm, '')
		.replace(/^\s*[-*+]\s+\[[ xX]\]\s*/gm, '')
		.replace(/^\s*[-*+>]\s+/gm, '')
		.replace(/^\s*\d+\.\s+/gm, '')
		.replace(/[*_~=|]/g, '')
		.replace(/\s+/g, ' ')
		.trim();
}

function countWordsInString(text: string): number {
	let words = 0;
	let inWord = false;
	for (let i = 0; i < text.length; i++) {
		const code = text.charCodeAt(i);
		const isSpace =
			code === 32 || code === 10 || code === 13 || code === 9 || code === 12 || code === 160;
		if (isSpace) {
			inWord = false;
		} else if (!inWord) {
			inWord = true;
			words++;
		}
	}
	return words;
}

export function countWords(title: string, content: string): { words: number; chars: number } {
	const words = countWordsInString(title) + countWordsInString(content);
	if (words === 0) return { words: 0, chars: 0 };
	const trimmedTitleLen = title.trim().length;
	const trimmedContentLen = content.trim().length;
	const chars =
		trimmedTitleLen > 0 && trimmedContentLen > 0
			? title.trimStart().length + 1 + content.trimEnd().length
			: trimmedTitleLen + trimmedContentLen;
	return { words, chars };
}

export type FormatAction =
	| 'heading'
	| 'bold'
	| 'italic'
	| 'strike'
	| 'code'
	| 'codeblock'
	| 'checklist'
	| 'bullet'
	| 'number'
	| 'quote'
	| 'link'
	| 'table'
	| 'hr';

export type BlockKind =
	| 'heading'
	| 'code'
	| 'table'
	| 'quote'
	| 'task'
	| 'bullet'
	| 'ordered'
	| 'hr'
	| 'paragraph';

export interface ParsedBlock {
	raw: string;
	kind: BlockKind;
	blankLinesBefore: number;
	startLine: number;
}

export function parseMarkdownBlocks(source: string): ParsedBlock[] {
	if (!source.trim()) {
		return [{ raw: '', kind: 'paragraph', blankLinesBefore: 0, startLine: 0 }];
	}

	const lines = source.replace(/\r\n/g, '\n').split('\n');
	const blocks: ParsedBlock[] = [];
	let i = 0;
	let pendingBlankLines = 0;

	while (i < lines.length) {
		const line = lines[i];

		if (!line.trim()) {
			pendingBlankLines++;
			i++;
			continue;
		}

		const startLine = i;
		const blankLinesBefore = pendingBlankLines;
		pendingBlankLines = 0;

		// Fenced code block
		if (/^```/.test(line)) {
			const buf = [line];
			i++;
			while (i < lines.length) {
				buf.push(lines[i]);
				if (/^```\s*$/.test(lines[i])) {
					i++;
					break;
				}
				i++;
			}
			blocks.push({ raw: buf.join('\n'), kind: 'code', blankLinesBefore, startLine });
			continue;
		}

		// Table
		if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
			const buf = [line, lines[i + 1]];
			i += 2;
			while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
				buf.push(lines[i]);
				i++;
			}
			blocks.push({ raw: buf.join('\n'), kind: 'table', blankLinesBefore, startLine });
			continue;
		}

		// Horizontal rule
		if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
			blocks.push({ raw: line, kind: 'hr', blankLinesBefore, startLine });
			i++;
			continue;
		}

		// Heading
		if (/^#{1,6}\s+/.test(line)) {
			blocks.push({ raw: line, kind: 'heading', blankLinesBefore, startLine });
			i++;
			continue;
		}

		// Task item (individual block so sibling items stay live-rendered)
		if (/^\s*[-*+]\s+\[([ xX])\]\s*/.test(line)) {
			blocks.push({ raw: line, kind: 'task', blankLinesBefore, startLine });
			i++;
			continue;
		}

		// Bullet item
		if (/^\s*[-*+]\s+/.test(line)) {
			blocks.push({ raw: line, kind: 'bullet', blankLinesBefore, startLine });
			i++;
			continue;
		}

		// Ordered list item
		if (/^\s*\d+\.\s+/.test(line)) {
			blocks.push({ raw: line, kind: 'ordered', blankLinesBefore, startLine });
			i++;
			continue;
		}

		// Blockquote
		if (/^\s*>\s?/.test(line)) {
			const buf: string[] = [];
			while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
				buf.push(lines[i]);
				i++;
			}
			blocks.push({ raw: buf.join('\n'), kind: 'quote', blankLinesBefore, startLine });
			continue;
		}

		// Paragraph
		const buf: string[] = [];
		while (
			i < lines.length &&
			lines[i].trim() &&
			!/^```/.test(lines[i]) &&
			!/^#{1,6}\s+/.test(lines[i]) &&
			!/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(lines[i]) &&
			!/^\s*>\s?/.test(lines[i]) &&
			!/^\s*[-*+]\s+/.test(lines[i]) &&
			!/^\s*\d+\.\s+/.test(lines[i]) &&
			!(lines[i].includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
		) {
			buf.push(lines[i]);
			i++;
		}
		blocks.push({ raw: buf.join('\n'), kind: 'paragraph', blankLinesBefore, startLine });
	}

	return blocks.length > 0
		? blocks
		: [{ raw: '', kind: 'paragraph', blankLinesBefore: 0, startLine: 0 }];
}

export function renderSingleBlock(raw: string): string {
	if (!raw.trim()) {
		return '<div class="h-6"></div>';
	}
	return renderMarkdown(raw);
}

