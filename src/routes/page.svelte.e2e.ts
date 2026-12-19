import { expect, test } from '@playwright/test';

test('full Apple Notes workflow: auth, nested folders, markdown preview, trash restore, dark mode', async ({
	page
}) => {
	const uniqueEmail = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;

	// 1. Unauthenticated redirect to /login
	await page.goto('/');
	await expect(page).toHaveURL(/\/login$/);
	await expect(page.getByRole('heading', { name: 'Magpie Notes' })).toBeVisible();

	// 2. Create account via Better Auth
	await page.getByRole('tab', { name: 'Create Account' }).click();
	await page.getByLabel('Name').fill('Test Writer');
	await page.getByLabel('Email').fill(uniqueEmail);
	await page.getByLabel('Password').fill('supersecret123');
	await page.getByRole('button', { name: 'Create Account' }).click();

	await expect(page).toHaveURL(/\/$/);
	await expect(page.getByText('Welcome to Magpie Notes').first()).toBeVisible();
	await expect(page.getByRole('tree', { name: 'Folders' }).getByText('Personal')).toBeVisible();
	await expect(page.getByRole('tree', { name: 'Folders' }).getByText('Ideas')).toBeVisible();

	// 3. Create a top-level folder and nested subfolder
	await page.getByRole('button', { name: 'New Folder' }).click();
	await page.getByPlaceholder('Folder name').fill('Work');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(page.getByRole('tree', { name: 'Folders' }).getByText('Work')).toBeVisible();

	// Hover Work folder to open options menu and create a nested subfolder
	const workRow = page.getByRole('tree', { name: 'Folders' }).getByText('Work');
	await workRow.hover();
	await page.getByRole('button', { name: 'Options for Work' }).click();
	await page.getByRole('menuitem', { name: 'New Subfolder' }).click();
	await page.getByPlaceholder('Folder name').fill('Projects');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(page.getByRole('tree', { name: 'Folders' }).getByText('Projects')).toBeVisible();

	// 4. Create a note in Projects, write Markdown in CodeMirror 6 live preview, and switch to View Mode via Checkmark icon
	await page.getByRole('button', { name: 'Create new note' }).click();
	await expect(page.getByLabel('Note title')).toHaveValue('');
	await page.getByLabel('Note title').fill('Sprint Plan');
	const cmContent = page.locator('.cm-content');
	await cmContent.click();
	await page.keyboard.type('## Goals\n- [ ] Ship live preview\n- [ ] Test dark mode');

	// Click checkmark icon to open clean View Mode
	await page.getByRole('button', { name: 'Done editing (open view mode)' }).click();
	const viewPane = page.getByLabel('Note view mode');
	await expect(viewPane.getByRole('heading', { name: 'Goals' })).toBeVisible();

	const firstCheckbox = viewPane.locator('input[type="checkbox"]').first();
	await expect(firstCheckbox).not.toBeChecked();
	await firstCheckbox.click();
	await expect(firstCheckbox).toBeChecked();

	// Wait for auto-save to finish (status hides once saved)
	await expect(page.getByText('Saving…', { exact: true })).toBeHidden({ timeout: 5000 });
	await expect(page.getByText('Saved', { exact: true })).toHaveCount(0);

	// 5. Open settings menu in sidebar, toggle Dark mode and Accent Color, and verify persistence across reload
	await page.getByRole('button', { name: 'Settings' }).click();
	await page
		.getByRole('group', { name: 'Color theme' })
		.getByRole('button', { name: 'Dark' })
		.click();
	await expect(page.locator('html')).toHaveClass(/dark/);

	const accentGroup = page.getByRole('radiogroup', { name: 'Accent color' });
	await accentGroup.getByRole('radio', { name: 'Green' }).click();
	await expect(page.locator('html')).toHaveAttribute('data-accent', 'green');
	await expect(page.locator('html')).toHaveAttribute('data-accent-pref', 'green');

	await page.reload();
	await expect(page.locator('html')).toHaveClass(/dark/);
	await expect(page.locator('html')).toHaveAttribute('data-accent', 'green');
	await expect(page.locator('html')).toHaveAttribute('data-accent-pref', 'green');
	await expect(page.getByText('Sprint Plan').first()).toBeVisible();

	// 5b. Switch accent to Random and verify it picks a new random accent on reload
	await page.getByRole('button', { name: 'Settings' }).click();
	await page
		.getByRole('radiogroup', { name: 'Accent color' })
		.getByRole('radio', { name: 'Random' })
		.click();
	await expect(page.locator('html')).toHaveAttribute('data-accent-pref', 'random');
	const firstRandomAccent = await page.locator('html').getAttribute('data-accent');
	expect(firstRandomAccent).toMatch(/^(yellow|orange|red|pink|purple|blue|green)$/);

	await page.reload();
	await expect(page.locator('html')).toHaveAttribute('data-accent-pref', 'random');
	const secondRandomAccent = await page.locator('html').getAttribute('data-accent');
	expect(secondRandomAccent).toMatch(/^(yellow|orange|red|pink|purple|blue|green)$/);
	expect(secondRandomAccent).not.toBe(firstRandomAccent);

	// 6. Soft-delete note via sidebar options menu -> expand Recently Deleted -> Recover
	const sprintNoteRow = page.getByRole('tree', { name: 'Folders' }).getByText('Sprint Plan');
	await sprintNoteRow.hover();
	await page.getByRole('button', { name: 'Options for Sprint Plan' }).click();
	await page.getByRole('menuitem', { name: 'Delete Note' }).click();
	await expect(page.getByText('Moved to Recently Deleted')).toBeVisible();

	await page.getByRole('button', { name: /Recently Deleted/ }).click();
	await expect(page.getByText('Sprint Plan').first()).toBeVisible();
	await page.getByText('Sprint Plan').first().click();
	await page.getByRole('button', { name: 'Recover Note' }).click();
	await expect(page.getByText('Note recovered')).toBeVisible();

	await expect(page.getByRole('tree', { name: 'Folders' }).getByText('Sprint Plan')).toBeVisible();
});
