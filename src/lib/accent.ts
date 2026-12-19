export type AccentColor = 'yellow' | 'orange' | 'red' | 'pink' | 'purple' | 'blue' | 'green';
export type AccentPreference = AccentColor | 'random';

export interface AccentOption {
	id: AccentColor;
	label: string;
	swatchLight: string;
	swatchDark: string;
}

export const ACCENT_STORAGE_KEY = 'magpie-accent';
export const ACCENT_LAST_RANDOM_KEY = 'magpie-accent-last-random';
export const DEFAULT_ACCENT: AccentColor = 'yellow';

export const ACCENT_OPTIONS: readonly AccentOption[] = [
	{ id: 'yellow', label: 'Yellow', swatchLight: '#d99b00', swatchDark: '#f5c231' },
	{ id: 'orange', label: 'Orange', swatchLight: '#d45b0b', swatchDark: '#fb923c' },
	{ id: 'red', label: 'Red', swatchLight: '#d63344', swatchDark: '#f87171' },
	{ id: 'pink', label: 'Pink', swatchLight: '#cc2b7a', swatchDark: '#f472b6' },
	{ id: 'purple', label: 'Purple', swatchLight: '#7c3aed', swatchDark: '#a78bfa' },
	{ id: 'blue', label: 'Blue', swatchLight: '#0071e3', swatchDark: '#60a5fa' },
	{ id: 'green', label: 'Green', swatchLight: '#1d8f48', swatchDark: '#4ade80' }
] as const;

export const ACCENT_COLORS: readonly AccentColor[] = ACCENT_OPTIONS.map((option) => option.id);

export function isAccentColor(value: string | null | undefined): value is AccentColor {
	return typeof value === 'string' && (ACCENT_COLORS as readonly string[]).includes(value);
}

export function isAccentPreference(value: string | null | undefined): value is AccentPreference {
	return value === 'random' || isAccentColor(value);
}

export function pickRandomAccent(exclude?: AccentColor | null): AccentColor {
	const pool =
		exclude && ACCENT_COLORS.length > 1
			? ACCENT_COLORS.filter((color) => color !== exclude)
			: ACCENT_COLORS;
	return pool[Math.floor(Math.random() * pool.length)] ?? DEFAULT_ACCENT;
}

export function getAccentLabel(accent: AccentColor): string {
	return ACCENT_OPTIONS.find((option) => option.id === accent)?.label ?? 'Yellow';
}

export function applyAccentToDocument(pref: AccentPreference, resolved: AccentColor): void {
	document.documentElement.dataset.accent = resolved;
	document.documentElement.dataset.accentPref = pref;
}
