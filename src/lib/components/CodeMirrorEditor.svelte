<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte';
	import { Compartment, EditorSelection, EditorState } from '@codemirror/state';
	import { EditorView, drawSelection, keymap, panels, placeholder } from '@codemirror/view';
	import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
	import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
	import { GFM } from '@lezer/markdown';
	import { Vim, getCM, vim } from '@replit/codemirror-vim';
	import type { FormatAction } from '#lib/markdown.ts';
	import {
		applyEditorFormat,
		headingFoldExtension,
		livePreviewPlugin,
		setCollapsedHeadingsEffect,
		smartMarkdownEnter,
		textSelectionPlugin
	} from '#lib/editor/livePreview.ts';

	interface Props {
		noteId: string;
		value: string;
		collapsedHeadingIndices: Set<number>;
		vimEnabled: boolean;
		placeholderText?: string;
		panelContainerEl?: HTMLElement;
		onChange: (nextValue: string) => void;
		onCollapsedChange: (indices: Set<number>) => void;
		onVimModeChange?: (mode: string) => void;
		onVimNotification?: (message: string, duration?: number) => void;
		onSaveCommand?: () => void;
	}

	let {
		noteId,
		value,
		collapsedHeadingIndices,
		vimEnabled,
		placeholderText = 'Start writing in Markdown…',
		panelContainerEl,
		onChange,
		onCollapsedChange,
		onVimModeChange,
		onVimNotification,
		onSaveCommand
	}: Props = $props();

	let hostEl: HTMLDivElement | undefined = $state();
	let view: EditorView | null = null;
	const vimCompartment = new Compartment();
	const panelCompartment = new Compartment();
	const hookedCMs = new WeakSet<object>();

	let mountedNoteId: string | null = null;
	let lastKnownValue = '';
	let saveCallbackRef: (() => void) | undefined = undefined;
	let vimNotificationRef: ((message: string, duration?: number) => void) | undefined = undefined;

	$effect(() => {
		saveCallbackRef = onSaveCommand;
		vimNotificationRef = onVimNotification;
	});

	function readVimModeLabel(editorView: EditorView): string {
		const cm = getCM(editorView);
		const v = cm?.state?.vim;
		if (!v) return 'NORMAL';
		if (v.insertMode) return cm?.state?.overwrite ? 'REPLACE' : 'INSERT';
		if (v.visualBlock) return 'V-BLOCK';
		if (v.visualLine) return 'V-LINE';
		if (v.visualMode) return 'VISUAL';
		return 'NORMAL';
	}

	function exitToNormalMode(editorView: EditorView) {
		if (!vimEnabled) return;
		const cm = getCM(editorView);
		const v = cm?.state?.vim;
		if (!cm || !v) return;
		if (v.visualMode || v.visualLine || v.visualBlock || v.insertMode) {
			Vim.handleKey(cm, '<Esc>', 'user');
			onVimModeChange?.(readVimModeLabel(editorView));
		}
	}

	function attachVimModeListener(editorView: EditorView) {
		const cm = getCM(editorView);
		if (!cm || hookedCMs.has(cm)) return;
		hookedCMs.add(cm);

		const originalOpenNotification = cm.openNotification.bind(cm);
		cm.openNotification = (
			template: Node,
			options?: { bottom?: boolean; duration?: number }
		) => {
			const text = (template?.textContent ?? '').trim();
			const isPersistent = options?.duration === 0;
			const isMultiLine = text.includes('\n');
			if (text && !isPersistent && !isMultiLine && vimNotificationRef) {
				vimNotificationRef(text, options?.duration);
				return () => {};
			}
			return originalOpenNotification(template, options ?? {});
		};

		cm.on('vim-mode-change', (evt: { mode?: string; subMode?: string }) => {
			if (!onVimModeChange) return;
			if (evt?.mode === 'insert') {
				onVimModeChange('INSERT');
			} else if (evt?.mode === 'replace') {
				onVimModeChange('REPLACE');
			} else if (evt?.mode === 'visual') {
				if (evt.subMode === 'linewise') onVimModeChange('V-LINE');
				else if (evt.subMode === 'blockwise') onVimModeChange('V-BLOCK');
				else onVimModeChange('VISUAL');
			} else {
				onVimModeChange('NORMAL');
			}
		});
	}

	function shouldAutoFocus(): boolean {
		const active = document.activeElement;
		if (
			active instanceof HTMLElement &&
			(active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')
		) {
			return false;
		}
		return true;
	}

	function createEditorState(docText: string, initialVim: boolean): EditorState {
		return EditorState.create({
			doc: docText,
			extensions: [
				panelCompartment.of(panelContainerEl ? panels({ bottomContainer: panelContainerEl }) : []),
				vimCompartment.of(initialVim ? vim() : []),
				drawSelection(),
				markdown({ base: markdownLanguage, extensions: GFM }),
				history(),
				keymap.of([
					{
						key: 'Mod-b',
						run: (v) => {
							applyEditorFormat(v, 'bold');
							return true;
						}
					},
					{
						key: 'Mod-i',
						run: (v) => {
							applyEditorFormat(v, 'italic');
							return true;
						}
					},
					{
						key: 'Enter',
						run: smartMarkdownEnter
					},
					indentWithTab,
					...defaultKeymap,
					...historyKeymap,
					{
						key: 'Escape',
						run: (v) => {
							v.focus();
							return true;
						}
					}
				]),
				EditorView.lineWrapping,
				placeholder(placeholderText),
				livePreviewPlugin,
				textSelectionPlugin,
				headingFoldExtension((indices) => onCollapsedChange(indices)),
				EditorView.domEventHandlers({
					blur() {
						requestAnimationFrame(() => {
							if (!view || !view.dom.isConnected) return;
							if (!document.hasFocus()) return;
							const active = document.activeElement;
							const focusDroppedToPage =
								!active || active === document.body || active === document.documentElement;
							if (!focusDroppedToPage) return;
							// Do not steal focus if a modal dialog or menu is open
							if (document.querySelector('[role="dialog"], [role="menu"]')) return;
							exitToNormalMode(view);
							view.focus();
						});
						return false;
					}
				}),
				EditorView.updateListener.of((update) => {
					if (update.docChanged) {
						const nextDoc = update.state.doc.toString();
						lastKnownValue = nextDoc;
						onChange(nextDoc);
					}
					if (vimEnabled && onVimModeChange && (update.selectionSet || update.docChanged || update.focusChanged)) {
						onVimModeChange(readVimModeLabel(update.view));
					}
				})
			]
		});
	}

	let vimExRegistered = false;

	onMount(() => {
		if (!hostEl) return;

		if (!vimExRegistered) {
			vimExRegistered = true;
			Vim.defineEx('write', 'w', () => {
				saveCallbackRef?.();
			});
		}

		mountedNoteId = noteId;
		lastKnownValue = value;

		view = new EditorView({
			state: createEditorState(value, vimEnabled),
			parent: hostEl
		});

		if (collapsedHeadingIndices.size > 0) {
			view.dispatch({ effects: setCollapsedHeadingsEffect.of(collapsedHeadingIndices) });
		}

		if (vimEnabled) {
			attachVimModeListener(view);
			onVimModeChange?.(readVimModeLabel(view));
		}

		// Auto-focus editor on mount so typing and Vim bindings work immediately
		if (shouldAutoFocus()) {
			view.focus();
		}

		// Catch Escape in capture phase before browser-level handlers can steal focus
		const handleWindowKeydownCapture = (e: KeyboardEvent) => {
			if (e.key !== 'Escape' || !view || !vimEnabled) return;
			if (!view.hasFocus) return;
			if (document.querySelector('[role="dialog"], [role="menu"]')) return;
			const cm = getCM(view);
			if (cm?.state?.dialog) return;
			const v = cm?.state?.vim;
			if (v && (v.visualMode || v.visualLine || v.visualBlock || v.insertMode)) {
				e.preventDefault();
				e.stopPropagation();
				Vim.handleKey(cm, '<Esc>', 'user');
				onVimModeChange?.(readVimModeLabel(view));
				view.focus();
			}
		};
		window.addEventListener('keydown', handleWindowKeydownCapture, true);

		return () => {
			window.removeEventListener('keydown', handleWindowKeydownCapture, true);
		};
	});

	onDestroy(() => {
		view?.destroy();
		view = null;
	});

	// Sync note switching (fresh undo history) and external value updates
	$effect(() => {
		const targetNoteId = noteId;
		const targetValue = value;
		const targetCollapsed = collapsedHeadingIndices;
		const currentVim = vimEnabled;

		untrack(() => {
			if (!view) return;

			if (targetNoteId !== mountedNoteId) {
				mountedNoteId = targetNoteId;
				lastKnownValue = targetValue;
				view.setState(createEditorState(targetValue, currentVim));
				if (targetCollapsed.size > 0) {
					view.dispatch({ effects: setCollapsedHeadingsEffect.of(targetCollapsed) });
				}
				if (currentVim) {
					attachVimModeListener(view);
					onVimModeChange?.(readVimModeLabel(view));
				}
				if (shouldAutoFocus()) {
					view.focus();
				}
				return;
			}

			if (targetValue !== lastKnownValue && targetValue !== view.state.doc.toString()) {
				lastKnownValue = targetValue;
				view.dispatch({
					changes: { from: 0, to: view.state.doc.length, insert: targetValue }
				});
			}
		});
	});

	// Reconfigure Vim mode dynamically without recreating editor state
	$effect(() => {
		const enabled = vimEnabled;
		untrack(() => {
			if (!view) return;
			view.dispatch({
				effects: vimCompartment.reconfigure(enabled ? vim() : [])
			});
			if (enabled) {
				attachVimModeListener(view);
				if (shouldAutoFocus()) {
					view.focus();
				}
			}
			if (onVimModeChange) {
				onVimModeChange(enabled ? readVimModeLabel(view) : '');
			}
		});
	});

	// Sync dedicated Vim panel container above the floating edit dock
	$effect(() => {
		const container = panelContainerEl;
		untrack(() => {
			if (!view) return;
			view.dispatch({
				effects: panelCompartment.reconfigure(
					container ? panels({ bottomContainer: container }) : []
				)
			});
		});
	});

	// Sync external collapsed heading changes (e.g. restored from localStorage or toggled in View mode)
	$effect(() => {
		const nextCollapsed = collapsedHeadingIndices;
		untrack(() => {
			if (!view) return;
			view.dispatch({ effects: setCollapsedHeadingsEffect.of(nextCollapsed) });
		});
	});

	export function focus(target: 'start' | 'end' | { searchRaw?: string } = 'end') {
		if (!view) return;
		const doc = view.state.doc;
		let pos = target === 'start' ? 0 : doc.length;

		if (typeof target === 'object' && target.searchRaw) {
			const firstLine = target.searchRaw.split('\n')[0]?.trim();
			if (firstLine) {
				const idx = doc.toString().indexOf(firstLine);
				if (idx !== -1) {
					const line = doc.lineAt(idx);
					pos = line.to;
				}
			}
		}

		view.dispatch({
			selection: EditorSelection.cursor(pos),
			scrollIntoView: true
		});
		view.focus();
	}

	export function focusCurrent() {
		view?.focus();
	}

	export function applyFormat(action: FormatAction) {
		if (!view) return;
		applyEditorFormat(view, action);
	}
</script>

<div bind:this={hostEl} class="magpie-cm-host min-h-[220px] flex-1"></div>
