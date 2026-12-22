<script module lang="ts">
	import type { EditorView as CMEditorView } from '@codemirror/view';

	type VimModule = typeof import('@replit/codemirror-vim');

	let loadedVimModule: VimModule | null = null;
	let vimModulePromise: Promise<VimModule> | null = null;
	let activeSaveCallback: (() => void) | undefined = undefined;
	const VIM_CENTER_RATIO = 0.4;

	function loadVimModule(): Promise<VimModule> {
		if (loadedVimModule) return Promise.resolve(loadedVimModule);
		if (!vimModulePromise) {
			vimModulePromise = import('@replit/codemirror-vim').then((mod) => {
				loadedVimModule = mod;
				const { Vim } = mod;

				Vim.noremap('H', '^', '');
				Vim.noremap('L', '$', '');

				Vim.defineAction('scrollToCursor', (cm, actionArgs) => {
					const targetView = (cm as unknown as { cm6?: CMEditorView }).cm6;
					if (!targetView) return;
					const pos =
						actionArgs?.position === 'top' || actionArgs?.position === 'bottom'
							? actionArgs.position
							: 'center';
					scrollCursorToPosition(targetView, pos, VIM_CENTER_RATIO);
				});

				for (const key of ['<C-d>', '<C-u>', '<C-f>', '<C-b>', 'G', 'gg', 'n', 'N']) {
					Vim.noremap(key, `${key}zz`, 'normal');
					Vim.noremap(key, `${key}zz`, 'visual');
				}

				Vim.defineEx('write', 'w', () => {
					activeSaveCallback?.();
				});

				return mod;
			});
		}
		return vimModulePromise;
	}

	function findScrollContainer(el: HTMLElement): HTMLElement | null {
		let parent = el.parentElement;
		while (parent) {
			const overflowY = getComputedStyle(parent).overflowY;
			if (overflowY === 'auto' || overflowY === 'scroll') {
				return parent;
			}
			parent = parent.parentElement;
		}
		return null;
	}

	function getContentScrollOffset(editorView: CMEditorView, scrollEl: HTMLElement): number {
		return (
			editorView.contentDOM.getBoundingClientRect().top -
			scrollEl.getBoundingClientRect().top +
			scrollEl.scrollTop
		);
	}

	function scrollCursorToPosition(
		editorView: CMEditorView,
		position: 'center' | 'top' | 'bottom',
		ratio = VIM_CENTER_RATIO
	) {
		const scrollEl = findScrollContainer(editorView.dom);
		if (!scrollEl) return;

		const applyScroll = () => {
			if (!editorView.dom.isConnected) return;
			const containerRect = scrollEl.getBoundingClientRect();
			const vv = typeof window !== 'undefined' ? window.visualViewport : null;
			const visibleTop = vv ? Math.max(containerRect.top, vv.offsetTop) : containerRect.top;
			const visibleBottom = vv
				? Math.min(containerRect.bottom, vv.offsetTop + vv.height)
				: containerRect.bottom;
			const topInset = Math.max(0, visibleTop - containerRect.top);
			const visibleHeight = Math.max(0, visibleBottom - visibleTop);
			if (visibleHeight <= 0) return;

			const head = editorView.state.selection.main.head;
			const coords = editorView.coordsAtPos(head);

			let cursorTopInScroll: number;
			let cursorBottomInScroll: number;

			if (coords) {
				cursorTopInScroll = coords.top - containerRect.top + scrollEl.scrollTop;
				cursorBottomInScroll = coords.bottom - containerRect.top + scrollEl.scrollTop;
			} else {
				const block = editorView.lineBlockAt(head);
				const contentOffset = getContentScrollOffset(editorView, scrollEl);
				cursorTopInScroll = contentOffset + block.top;
				cursorBottomInScroll = contentOffset + block.bottom;
			}

			let targetScrollTop: number;
			if (position === 'top') {
				targetScrollTop = cursorTopInScroll - topInset - 16;
			} else if (position === 'bottom') {
				targetScrollTop = cursorBottomInScroll - (topInset + visibleHeight) + 96;
			} else {
				const cursorMid = (cursorTopInScroll + cursorBottomInScroll) / 2;
				targetScrollTop = cursorMid - (topInset + visibleHeight * ratio);
			}

			const maxScrollTop = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
			scrollEl.scrollTop = Math.min(maxScrollTop, Math.max(0, targetScrollTop));
		};

		applyScroll();
		requestAnimationFrame(applyScroll);
	}
</script>

<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte';
	import { Compartment, EditorSelection, EditorState, Prec } from '@codemirror/state';
	import { EditorView, drawSelection, keymap, panels, placeholder } from '@codemirror/view';
	import {
		defaultKeymap,
		history,
		historyKeymap,
		indentLess,
		indentMore
	} from '@codemirror/commands';
	import { indentUnit } from '@codemirror/language';
	import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
	import { GFM } from '@lezer/markdown';
	import type { FormatAction } from '#lib/markdown.ts';
	import {
		applyEditorFormat,
		headingFoldExtension,
		livePreviewPlugin,
		setCollapsedFoldsEffect,
		smartMarkdownBackspace,
		smartMarkdownEnter,
		textSelectionPlugin,
		toggleFoldAtCursor
	} from '#lib/editor/livePreview.ts';

	interface Props {
		noteId: string;
		value: string;
		collapsedFoldIds: Set<string>;
		vimEnabled: boolean;
		autoFocus?: boolean;
		placeholderText?: string;
		panelContainerEl?: HTMLElement;
		onChange: (nextValue: string) => void;
		onCollapsedChange: (ids: Set<string>) => void;
		onVimModeChange?: (mode: string) => void;
		onVimNotification?: (message: string, duration?: number) => void;
		onSaveCommand?: () => void;
	}

	let {
		noteId,
		value,
		collapsedFoldIds,
		vimEnabled,
		autoFocus = true,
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
	let editorMounted = $state(false);
	const vimCompartment = new Compartment();
	const panelCompartment = new Compartment();
	const hookedCMs = new WeakSet<object>();

	let mountedNoteId: string | null = null;
	let lastKnownValue = '';
	let vimNotificationRef: ((message: string, duration?: number) => void) | undefined = undefined;
	let destroyed = false;

	$effect(() => {
		activeSaveCallback = onSaveCommand;
		vimNotificationRef = onVimNotification;
	});

	function isVimNormalMode(editorView: EditorView): boolean {
		if (!vimEnabled) return false;
		if (!loadedVimModule) return true;
		const cm = loadedVimModule.getCM(editorView);
		if (cm?.state?.dialog) return false;
		const v = cm?.state?.vim;
		if (!v) return true;
		return !v.insertMode && !v.visualMode && !v.visualLine && !v.visualBlock;
	}

	function readVimModeLabel(editorView: EditorView): string {
		if (!loadedVimModule) return 'NORMAL';
		const cm = loadedVimModule.getCM(editorView);
		const v = cm?.state?.vim;
		if (!v) return 'NORMAL';
		if (v.insertMode) return cm?.state?.overwrite ? 'REPLACE' : 'INSERT';
		if (v.visualBlock) return 'V-BLOCK';
		if (v.visualLine) return 'V-LINE';
		if (v.visualMode) return 'VISUAL';
		return 'NORMAL';
	}

	function exitToNormalMode(editorView: EditorView) {
		if (!vimEnabled || !loadedVimModule) return;
		const cm = loadedVimModule.getCM(editorView);
		const v = cm?.state?.vim;
		if (!cm || !v) return;
		if (v.visualMode || v.visualLine || v.visualBlock || v.insertMode) {
			loadedVimModule.Vim.handleKey(cm, '<Esc>', 'user');
			onVimModeChange?.(readVimModeLabel(editorView));
		}
	}

	function attachVimModeListener(editorView: EditorView) {
		if (!loadedVimModule) return;
		const cm = loadedVimModule.getCM(editorView);
		if (!cm || hookedCMs.has(cm)) return;
		hookedCMs.add(cm);

		// CodeMirror's .cm-scroller uses overflow: visible, so delegate Vim's scroll
		// measurements and movements to the actual scrollable editor pane.
		const originalGetScrollInfo = cm.getScrollInfo.bind(cm);
		cm.getScrollInfo = () => {
			const scrollEl = findScrollContainer(editorView.dom);
			if (!scrollEl) return originalGetScrollInfo();
			const contentOffset = getContentScrollOffset(editorView, scrollEl);
			return {
				left: scrollEl.scrollLeft,
				top: scrollEl.scrollTop - contentOffset,
				height: scrollEl.scrollHeight,
				width: scrollEl.scrollWidth,
				clientHeight: scrollEl.clientHeight,
				clientWidth: scrollEl.clientWidth
			};
		};

		const originalScrollTo = cm.scrollTo.bind(cm);
		cm.scrollTo = (x?: number | null, y?: number | null) => {
			const scrollEl = findScrollContainer(editorView.dom);
			if (!scrollEl) {
				originalScrollTo(x, y);
				return;
			}
			if (x != null) scrollEl.scrollLeft = x;
			if (y != null) {
				const contentOffset = getContentScrollOffset(editorView, scrollEl);
				const maxScrollTop = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
				scrollEl.scrollTop = Math.min(maxScrollTop, Math.max(0, y + contentOffset));
			}
		};

		const originalFindPosV = cm.findPosV.bind(cm);
		cm.findPosV = (start, amount, unit, goalColumn) => {
			if (unit === 'page') {
				const scrollEl = findScrollContainer(editorView.dom);
				if (scrollEl) {
					const lineHeight = Math.max(1, cm.defaultTextHeight());
					const pageLines = Math.max(1, Math.floor(scrollEl.clientHeight / lineHeight));
					return originalFindPosV(start, amount * pageLines, 'line', goalColumn);
				}
			}
			return originalFindPosV(start, amount, unit, goalColumn);
		};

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

	async function enableVimOnView(editorView: EditorView) {
		const mod = await loadVimModule();
		if (destroyed || view !== editorView || !vimEnabled) return;
		editorView.dispatch({
			effects: vimCompartment.reconfigure(mod.vim())
		});
		attachVimModeListener(editorView);
		onVimModeChange?.(readVimModeLabel(editorView));
		if (shouldAutoFocus()) {
			editorView.focus();
		}
	}

	function shouldAutoFocus(): boolean {
		if (!autoFocus) return false;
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
		const vimExt = initialVim && loadedVimModule ? loadedVimModule.vim() : [];
		return EditorState.create({
			doc: docText,
			extensions: [
				EditorState.tabSize.of(4),
				indentUnit.of('    '),
				Prec.high(
					EditorView.domEventHandlers({
						keydown(event, editorView) {
							if (
								event.key === 'Tab' &&
								!event.ctrlKey &&
								!event.metaKey &&
								!event.altKey &&
								isVimNormalMode(editorView)
							) {
								event.preventDefault();
								if (!event.shiftKey) {
									toggleFoldAtCursor(editorView);
								}
								return true;
							}
							return false;
						}
					})
				),
				panelCompartment.of(panelContainerEl ? panels({ bottomContainer: panelContainerEl }) : []),
				vimCompartment.of(vimExt),
				EditorView.contentAttributes.of({
					spellcheck: 'true',
					autocorrect: 'on',
					autocapitalize: 'sentences',
					writingsuggestions: 'true'
				}),
				drawSelection(),
				markdown({ base: markdownLanguage, extensions: [GFM, { remove: ['IndentedCode'] }] }),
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
					{
						key: 'Backspace',
						run: smartMarkdownBackspace
					},
					{
						key: 'Tab',
						run: (v) => {
							if (isVimNormalMode(v)) {
								toggleFoldAtCursor(v);
								return true;
							}
							return indentMore(v);
						},
						shift: (v) => {
							if (isVimNormalMode(v)) return true;
							return indentLess(v);
						}
					},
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
				headingFoldExtension((ids) => onCollapsedChange(ids)),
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
					if (
						vimEnabled &&
						loadedVimModule &&
						onVimModeChange &&
						(update.selectionSet || update.docChanged || update.focusChanged)
					) {
						onVimModeChange(readVimModeLabel(update.view));
					}
				})
			]
		});
	}

	onMount(() => {
		if (!hostEl) return;

		mountedNoteId = noteId;
		lastKnownValue = value;

		view = new EditorView({
			state: createEditorState(value, vimEnabled),
			parent: hostEl
		});
		editorMounted = true;

		if (collapsedFoldIds.size > 0) {
			view.dispatch({ effects: setCollapsedFoldsEffect.of(collapsedFoldIds) });
		}

		if (vimEnabled) {
			if (loadedVimModule) {
				attachVimModeListener(view);
				onVimModeChange?.(readVimModeLabel(view));
			} else {
				void enableVimOnView(view);
			}
		}

		// Auto-focus editor on mount so typing and Vim bindings work immediately
		if (shouldAutoFocus()) {
			view.focus();
		}

		// Catch Escape in capture phase before browser-level handlers can steal focus
		const handleWindowKeydownCapture = (e: KeyboardEvent) => {
			if (e.key !== 'Escape' || !view || !vimEnabled || !loadedVimModule) return;
			if (!view.hasFocus) return;
			if (document.querySelector('[role="dialog"], [role="menu"]')) return;
			const cm = loadedVimModule.getCM(view);
			if (cm?.state?.dialog) return;
			const v = cm?.state?.vim;
			if (v && (v.visualMode || v.visualLine || v.visualBlock || v.insertMode)) {
				e.preventDefault();
				e.stopPropagation();
				loadedVimModule.Vim.handleKey(cm, '<Esc>', 'user');
				onVimModeChange?.(readVimModeLabel(view));
				view.focus();
			}
		};
		window.addEventListener('keydown', handleWindowKeydownCapture, true);

		// Re-center the cursor above the virtual keyboard when it opens on touch devices
		const vv = window.visualViewport;
		let lastVvHeight = vv ? vv.height : window.innerHeight;
		const handleVisualViewportResize = () => {
			if (!vv) return;
			const nextHeight = vv.height;
			const keyboardOpen = window.innerHeight - nextHeight > 100;
			if (keyboardOpen && nextHeight < lastVvHeight && view?.hasFocus) {
				scrollCursorToPosition(view, 'center', VIM_CENTER_RATIO);
			}
			lastVvHeight = nextHeight;
		};
		vv?.addEventListener('resize', handleVisualViewportResize);

		return () => {
			window.removeEventListener('keydown', handleWindowKeydownCapture, true);
			vv?.removeEventListener('resize', handleVisualViewportResize);
		};
	});

	onDestroy(() => {
		destroyed = true;
		if (activeSaveCallback === onSaveCommand) {
			activeSaveCallback = undefined;
		}
		view?.destroy();
		view = null;
	});

	// Sync note switching (fresh undo history) and external value updates
	$effect(() => {
		const targetNoteId = noteId;
		const targetValue = value;
		const targetCollapsed = collapsedFoldIds;
		const currentVim = vimEnabled;

		untrack(() => {
			if (!view) return;

			if (targetNoteId !== mountedNoteId) {
				mountedNoteId = targetNoteId;
				lastKnownValue = targetValue;
				view.setState(createEditorState(targetValue, currentVim));
				if (targetCollapsed.size > 0) {
					view.dispatch({ effects: setCollapsedFoldsEffect.of(targetCollapsed) });
				}
				if (currentVim) {
					if (loadedVimModule) {
						attachVimModeListener(view);
						onVimModeChange?.(readVimModeLabel(view));
					} else {
						void enableVimOnView(view);
					}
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
			if (enabled) {
				if (loadedVimModule) {
					view.dispatch({
						effects: vimCompartment.reconfigure(loadedVimModule.vim())
					});
					attachVimModeListener(view);
					if (shouldAutoFocus()) {
						view.focus();
					}
					onVimModeChange?.(readVimModeLabel(view));
				} else {
					void enableVimOnView(view);
				}
			} else {
				view.dispatch({
					effects: vimCompartment.reconfigure([])
				});
				onVimModeChange?.('');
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

	// Sync external collapsed fold changes (e.g. restored from localStorage or toggled in View mode)
	$effect(() => {
		const nextCollapsed = collapsedFoldIds;
		untrack(() => {
			if (!view) return;
			view.dispatch({ effects: setCollapsedFoldsEffect.of(nextCollapsed) });
		});
	});

	export function startFirstPoint() {
		if (!view) return;
		const doc = view.state.doc;
		const firstLine = doc.line(1);
		let startedPoint = false;

		if (doc.length === 0) {
			view.dispatch({
				changes: { from: 0, to: 0, insert: '- ' },
				selection: EditorSelection.cursor(2),
				scrollIntoView: true
			});
			startedPoint = true;
		} else if (firstLine.text.trim().length === 0) {
			view.dispatch({
				changes: { from: firstLine.from, to: firstLine.to, insert: '- ' },
				selection: EditorSelection.cursor(firstLine.from + 2),
				scrollIntoView: true
			});
			startedPoint = true;
		} else if (/^[ \t]*[-*+]\s+$/.test(firstLine.text)) {
			view.dispatch({
				selection: EditorSelection.cursor(firstLine.to),
				scrollIntoView: true
			});
			startedPoint = true;
		} else {
			view.dispatch({
				selection: EditorSelection.cursor(0),
				scrollIntoView: true
			});
		}

		view.focus();

		if (startedPoint && vimEnabled && loadedVimModule) {
			const cm = loadedVimModule.getCM(view);
			const v = cm?.state?.vim;
			if (cm && v && !v.insertMode) {
				loadedVimModule.Vim.handleKey(cm, 'A', 'user');
				onVimModeChange?.(readVimModeLabel(view));
			}
		}
	}

	export function focus(
		target: 'start' | 'end' | { line?: number; searchRaw?: string } = 'end',
		options?: { center?: boolean }
	) {
		if (!view) return;
		const doc = view.state.doc;
		let pos = target === 'start' ? 0 : doc.length;

		if (typeof target === 'object') {
			if (typeof target.line === 'number' && Number.isFinite(target.line)) {
				const lineNum = Math.min(Math.max(1, target.line + 1), doc.lines);
				pos = doc.line(lineNum).to;
			} else if (target.searchRaw) {
				const firstLine = target.searchRaw.split('\n')[0]?.trim();
				if (firstLine) {
					const idx = doc.toString().indexOf(firstLine);
					if (idx !== -1) {
						pos = doc.lineAt(idx).to;
					}
				}
			}
		}

		view.dispatch({
			selection: EditorSelection.cursor(pos),
			scrollIntoView: !options?.center
		});
		view.focus();

		if (options?.center) {
			scrollCursorToPosition(view, 'center', VIM_CENTER_RATIO);
		}
	}

	export function focusCurrent() {
		view?.focus();
	}

	export function applyFormat(action: FormatAction) {
		if (!view) return;
		applyEditorFormat(view, action);
	}
</script>

<div class="relative flex min-h-[220px] flex-1 flex-col">
	{#if !editorMounted}
		<div
			role="status"
			aria-label="Loading note"
			class="absolute inset-0 z-10 flex items-center justify-center py-12 text-sm text-[var(--notes-text-muted)] select-none"
		>
			<div class="flex items-center gap-2.5">
				<span
					class="h-4 w-4 animate-spin rounded-full border-2 border-[var(--notes-border)] border-t-[var(--notes-accent)]"
					aria-hidden="true"
				></span>
				<span>Loading note…</span>
			</div>
		</div>
	{/if}
	<div bind:this={hostEl} class="magpie-cm-host min-h-[220px] flex-1"></div>
</div>
