import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	countWords,
	parseMarkdownBlocks,
	renderMarkdown,
	stripMarkdown,
	toggleTaskLine
} from './markdown.ts';

describe('renderMarkdown inline parsing & sanitization', () => {
	it('does not double-escape query parameters in links or images', () => {
		const html = renderMarkdown('[Docs](https://example.com/search?a=1&b=2)');
		assert.match(html, /href="https:\/\/example\.com\/search\?a=1&amp;b=2"/);
		assert.doesNotMatch(html, /&amp;amp;/);

		const imgHtml = renderMarkdown('![Logo](https://example.com/img.png?w=100&h=50)');
		assert.match(imgHtml, /src="https:\/\/example\.com\/img\.png\?w=100&amp;h=50"/);
		assert.doesNotMatch(imgHtml, /&amp;amp;/);
	});

	it('does not corrupt URLs containing underscores or asterisks', () => {
		const html = renderMarkdown('[Wiki](https://en.wikipedia.org/wiki/Foo__bar__baz)');
		assert.match(html, /href="https:\/\/en\.wikipedia\.org\/wiki\/Foo__bar__baz"/);
		assert.doesNotMatch(html, /href="[^"]*<strong>/);
	});

	it('strips unsafe javascript: URLs while formatting safe link labels', () => {
		const html = renderMarkdown('[**Click**](javascript:alert(1))');
		assert.doesNotMatch(html, /<a /);
		assert.doesNotMatch(html, /javascript:/);
		assert.match(html, /<strong>Click<\/strong>/);
	});

	it('preserves inline code spans inside links and resists placeholder collisions', () => {
		const html = renderMarkdown('Use [`foo_bar`](https://example.com/a_b) and \u0000MPC0\u0000');
		assert.match(html, /<a href="https:\/\/example\.com\/a_b"[^>]*><code>foo_bar<\/code><\/a>/);
	});
});

describe('countWords', () => {
	it('counts words accurately without trimming errors', () => {
		assert.deepEqual(countWords('', ''), { words: 0, chars: 0 });
		assert.deepEqual(countWords('   ', '  \n\t '), { words: 0, chars: 0 });
		assert.equal(countWords('Hello World', 'One two\nthree').words, 5);
		assert.equal(countWords('Title', '').words, 1);
	});
});

describe('parseMarkdownBlocks & toggleTaskLine', () => {
	it('records exact 0-based startLine for duplicate blocks and toggles single lines cleanly', () => {
		const doc = '# Title\n\n- [ ] Repeat\n- [ ] Repeat\n\nTrailing line';
		const blocks = parseMarkdownBlocks(doc);
		const taskBlocks = blocks.filter((b) => b.kind === 'task');
		assert.equal(taskBlocks.length, 2);
		assert.equal(taskBlocks[0].startLine, 2);
		assert.equal(taskBlocks[1].startLine, 3);

		const toggledSecond = toggleTaskLine(doc, taskBlocks[1].startLine);
		assert.equal(toggledSecond, '# Title\n\n- [ ] Repeat\n- [x] Repeat\n\nTrailing line');
	});
});

describe('stripMarkdown', () => {
	it('removes markdown syntax for clean search snippets', () => {
		const plain = stripMarkdown('## Heading\n- [x] **Bold** [link](https://example.com) `code`');
		assert.equal(plain, 'Heading Bold link code');
	});
});
