import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	ACCENT_COLORS,
	ACCENT_OPTIONS,
	getAccentLabel,
	isAccentColor,
	isAccentPreference,
	pickRandomAccent
} from './accent.ts';

describe('accent utilities', () => {
	it('validates concrete accent colors and preferences', () => {
		for (const color of ACCENT_COLORS) {
			assert.equal(isAccentColor(color), true);
			assert.equal(isAccentPreference(color), true);
		}
		assert.equal(isAccentColor('random'), false);
		assert.equal(isAccentPreference('random'), true);
		assert.equal(isAccentPreference('neon'), false);
		assert.equal(isAccentPreference(null), false);
	});

	it('returns human-readable labels for all accent colors', () => {
		assert.equal(ACCENT_OPTIONS.length, ACCENT_COLORS.length);
		assert.equal(getAccentLabel('yellow'), 'Yellow');
		assert.equal(getAccentLabel('green'), 'Green');
		assert.equal(getAccentLabel('blue'), 'Blue');
		assert.equal(getAccentLabel('red'), 'Red');
	});

	it('picks a random accent color and avoids the excluded color', () => {
		for (let i = 0; i < 40; i++) {
			const picked = pickRandomAccent('blue');
			assert.equal(isAccentColor(picked), true);
			assert.notEqual(picked, 'blue');
		}
	});
});
