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

function parseInline(text: string): string {
	// Extract inline code spans first so inner markdown characters aren't processed
	const codeSpans: string[] = [];
	let work = text.replace(/`([^`\n]+)`/g, (_match, code: string) => {
		const token = `\u0000CODE${codeSpans.length}\u0000`;
		codeSpans.push(`<code>${escapeHtml(code)}</code>`);
		return token;
	});

	work = escapeHtml(work);

	// Images ![alt](url)
	work = work.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_m, alt: string, url: string) => {
		const safe = sanitizeUrl(url);
		if (!safe) return escapeHtml(_m);
		return `<img src="${safe}" alt="${alt}" loading="lazy" />`;
	});

	// Links [label](url)
	work = work.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, url: string) => {
		const safe = sanitizeUrl(url);
		if (!safe) return label;
		const external = safe.startsWith('http://') || safe.startsWith('https://');
		const attrs = external ? ' target="_blank" rel="noopener noreferrer"' : '';
		return `<a href="${safe}"${attrs}>${label}</a>`;
	});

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

	// Restore inline code spans
	work = work.replace(/\u0000CODE(\d+)\u0000/g, (_m, idx: string) => codeSpans[Number(idx)] ?? '');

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
				const checked = m[1].toLowerCase() === 'x';
				const content = parseInline(m[2]);
				items.push(
					`<li class="task-item${checked ? ' is-checked' : ''}"><input type="checkbox" data-line-index="${i}"${checked ? ' checked' : ''} aria-label="Toggle task item" /><span>${content}</span></li>`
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
				const content = lines[i].replace(/^\s*[-*+]\s+/, '');
				items.push(`<li>${parseInline(content)}</li>`);
				i++;
			}
			out.push(`<ul>${items.join('')}</ul>`);
			continue;
		}

		// Ordered list
		if (/^\s*\d+\.\s+/.test(line)) {
			const startMatch = line.match(/^\s*(\d+)\.\s+/);
			const startNum = startMatch ? Number(startMatch[1]) : 1;
			const items: string[] = [];
			while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
				const content = lines[i].replace(/^\s*\d+\.\s+/, '');
				items.push(`<li>${parseInline(content)}</li>`);
				i++;
			}
			const startAttr = startNum > 1 ? ` start="${startNum}"` : '';
			out.push(`<ol${startAttr}>${items.join('')}</ol>`);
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

export function countWords(title: string, content: string): { words: number; chars: number } {
	const combined = `${title}\n${content}`.trim();
	if (!combined) return { words: 0, chars: 0 };
	const words = combined.split(/\s+/).filter(Boolean).length;
	return { words, chars: combined.length };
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

export function applyFormatToValue(
	value: string,
	start: number,
	end: number,
	action: FormatAction
): { value: string; selectionStart: number; selectionEnd: number } {
	const selected = value.slice(start, end);
	const before = value.slice(0, start);
	const after = value.slice(end);

	const wrapInline = (prefix: string, suffix: string, placeholder: string) => {
		const inner = selected || placeholder;
		const next = `${before}${prefix}${inner}${suffix}${after}`;
		return {
			value: next,
			selectionStart: start + prefix.length,
			selectionEnd: start + prefix.length + inner.length
		};
	};

	const prefixLines = (prefix: string) => {
		const lineStart = before.lastIndexOf('\n') + 1;
		const chunk = value.slice(lineStart, end);
		const lines = chunk.split('\n');
		const prefixed = lines.map((l) => (l.startsWith(prefix) ? l.slice(prefix.length) : `${prefix}${l}`)).join('\n');
		const next = `${value.slice(0, lineStart)}${prefixed}${after}`;
		return {
			value: next,
			selectionStart: lineStart,
			selectionEnd: lineStart + prefixed.length
		};
	};

	switch (action) {
		case 'bold':
			return wrapInline('**', '**', 'bold text');
		case 'italic':
			return wrapInline('*', '*', 'italic text');
		case 'strike':
			return wrapInline('~~', '~~', 'strikethrough');
		case 'code':
			return wrapInline('`', '`', 'code');
		case 'heading':
			return prefixLines('## ');
		case 'quote':
			return prefixLines('> ');
		case 'bullet':
			return prefixLines('- ');
		case 'checklist':
			return prefixLines('- [ ] ');
		case 'number': {
			const lineStart = before.lastIndexOf('\n') + 1;
			const chunk = value.slice(lineStart, end);
			const lines = chunk.split('\n');
			const numbered = lines.map((l, idx) => `${idx + 1}. ${l.replace(/^\d+\.\s+/, '')}`).join('\n');
			const next = `${value.slice(0, lineStart)}${numbered}${after}`;
			return {
				value: next,
				selectionStart: lineStart,
				selectionEnd: lineStart + numbered.length
			};
		}
		case 'codeblock': {
			const inner = selected || '// code here';
			const prefix = before.length > 0 && !before.endsWith('\n') ? '\n```\n' : '```\n';
			const suffix = '\n```\n';
			const next = `${before}${prefix}${inner}${suffix}${after}`;
			return {
				value: next,
				selectionStart: start + prefix.length,
				selectionEnd: start + prefix.length + inner.length
			};
		}
		case 'link': {
			const label = selected || 'link text';
			const insert = `[${label}](https://)`;
			const next = `${before}${insert}${after}`;
			const urlStart = start + label.length + 3;
			return {
				value: next,
				selectionStart: urlStart,
				selectionEnd: urlStart + 'https://'.length
			};
		}
		case 'table': {
			const prefix = before.length > 0 && !before.endsWith('\n') ? '\n\n' : '';
			const snippet = `| Column 1 | Column 2 |\n| --- | --- |\n| Value 1 | Value 2 |\n`;
			const next = `${before}${prefix}${snippet}${after}`;
			return {
				value: next,
				selectionStart: start + prefix.length + 2,
				selectionEnd: start + prefix.length + 10
			};
		}
		case 'hr': {
			const prefix = before.length > 0 && !before.endsWith('\n') ? '\n\n' : '';
			const insert = `${prefix}---\n\n`;
			const next = `${before}${insert}${after}`;
			const pos = start + insert.length;
			return { value: next, selectionStart: pos, selectionEnd: pos };
		}
	}
}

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
}

export function classifyMarkdownBlock(raw: string): BlockKind {
	const trimmed = raw.trim();
	if (!trimmed) return 'paragraph';
	if (/^```/.test(trimmed)) return 'code';
	const lines = raw.replace(/\r\n/g, '\n').split('\n');
	if (lines.length >= 2 && lines[0].includes('|') && isTableSeparator(lines[1])) return 'table';
	if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(trimmed)) return 'hr';
	if (/^#{1,6}\s+/.test(lines[0])) return 'heading';
	if (/^\s*[-*+]\s+\[([ xX])\]\s*/.test(lines[0])) return 'task';
	if (/^\s*[-*+]\s+/.test(lines[0])) return 'bullet';
	if (/^\s*\d+\.\s+/.test(lines[0])) return 'ordered';
	if (/^\s*>\s?/.test(lines[0])) return 'quote';
	return 'paragraph';
}

export function parseMarkdownBlocks(source: string): ParsedBlock[] {
	if (!source.trim()) {
		return [{ raw: '', kind: 'paragraph', blankLinesBefore: 0 }];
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
			blocks.push({ raw: buf.join('\n'), kind: 'code', blankLinesBefore });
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
			blocks.push({ raw: buf.join('\n'), kind: 'table', blankLinesBefore });
			continue;
		}

		// Horizontal rule
		if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
			blocks.push({ raw: line, kind: 'hr', blankLinesBefore });
			i++;
			continue;
		}

		// Heading
		if (/^#{1,6}\s+/.test(line)) {
			blocks.push({ raw: line, kind: 'heading', blankLinesBefore });
			i++;
			continue;
		}

		// Task item (individual block so sibling items stay live-rendered)
		if (/^\s*[-*+]\s+\[([ xX])\]\s*/.test(line)) {
			blocks.push({ raw: line, kind: 'task', blankLinesBefore });
			i++;
			continue;
		}

		// Bullet item
		if (/^\s*[-*+]\s+/.test(line)) {
			blocks.push({ raw: line, kind: 'bullet', blankLinesBefore });
			i++;
			continue;
		}

		// Ordered list item
		if (/^\s*\d+\.\s+/.test(line)) {
			blocks.push({ raw: line, kind: 'ordered', blankLinesBefore });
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
			blocks.push({ raw: buf.join('\n'), kind: 'quote', blankLinesBefore });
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
		blocks.push({ raw: buf.join('\n'), kind: 'paragraph', blankLinesBefore });
	}

	return blocks.length > 0 ? blocks : [{ raw: '', kind: 'paragraph', blankLinesBefore: 0 }];
}

export function serializeMarkdownBlocks(blocks: ParsedBlock[]): string {
	const nonEmpty = blocks.filter((b, idx) => b.raw.length > 0 || blocks.length === 1 || idx < blocks.length - 1);
	if (nonEmpty.length === 0) return '';
	if (nonEmpty.length === 1 && !nonEmpty[0].raw) return '';

	const parts: string[] = [];
	for (let i = 0; i < nonEmpty.length; i++) {
		const curr = nonEmpty[i];
		if (!curr.raw && i === nonEmpty.length - 1) continue;
		if (i === 0) {
			if (curr.blankLinesBefore > 0) {
				parts.push('\n'.repeat(curr.blankLinesBefore));
			}
		} else {
			parts.push('\n'.repeat(1 + curr.blankLinesBefore));
		}
		parts.push(curr.raw);
	}
	return parts.join('');
}

export function renderSingleBlock(raw: string): string {
	if (!raw.trim()) {
		return '<div class="h-6"></div>';
	}
	return renderMarkdown(raw);
}

