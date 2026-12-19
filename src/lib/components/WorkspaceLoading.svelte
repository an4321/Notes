<div
	role="status"
	aria-label="Loading notes"
	class="flex h-full w-full flex-col items-center justify-center gap-3.5 bg-[var(--notes-editor)] px-6 text-center select-none"
>
	<div
		class="flex h-12 w-12 flex-col overflow-hidden rounded-2xl border border-black/10 bg-white shadow-sm dark:border-white/10 dark:bg-[#2a2a2e]"
	>
		<div class="h-3.5 w-full bg-gradient-to-b from-[#facc15] to-[#eab308]"></div>
		<div class="flex flex-1 flex-col justify-center gap-1 px-2">
			<div class="h-[2px] w-full rounded-full bg-black/20 dark:bg-white/25"></div>
			<div class="h-[2px] w-3/4 rounded-full bg-black/15 dark:bg-white/20"></div>
		</div>
	</div>
	<div class="flex items-center gap-2 text-sm font-medium text-[var(--notes-text-muted)]">
		<span
			class="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[var(--notes-border)] border-t-[var(--notes-accent)]"
			aria-hidden="true"
		></span>
		<span>Loading notes…</span>
	</div>
</div>
