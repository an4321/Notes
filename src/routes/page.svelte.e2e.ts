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

	// Hover Work folder to create a nested subfolder
	const workRow = page.getByRole('tree', { name: 'Folders' }).getByText('Work');
	await workRow.hover();
	await page.getByRole('button', { name: 'New subfolder in Work' }).click();
	await page.getByPlaceholder('Folder name').fill('Projects');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(page.getByRole('tree', { name: 'Folders' }).getByText('Projects')).toBeVisible();

	// 4. Create a note in Projects, write Markdown with live preview, and switch to View Mode via Checkmark icon
	await page.getByRole('button', { name: 'Create new note' }).click();
	await page.getByLabel('Note title').fill('Sprint Plan');
	const activeBlock = page.getByLabel('Active Markdown block');
	await activeBlock.fill('## Goals');
	await activeBlock.press('Enter');

	// Heading immediately snaps into live preview as cursor moves to next block
	const liveEditor = page.getByLabel('Live preview Markdown editor');
	await expect(liveEditor.getByRole('heading', { name: 'Goals' })).toBeVisible();

	await page.getByLabel('Active Markdown block').fill('- [ ] Ship live preview');
	await page.getByLabel('Active Markdown block').press('Enter');
	await page.getByLabel('Active Markdown block').fill('- [ ] Test dark mode');

	// Click checkmark icon to open clean View Mode
	await page.getByRole('button', { name: 'Done editing (open view mode)' }).click();
	const viewPane = page.getByLabel('Note view mode');
	await expect(viewPane.getByRole('heading', { name: 'Goals' })).toBeVisible();

	const firstCheckbox = viewPane.locator('input[type="checkbox"]').first();
	await expect(firstCheckbox).not.toBeChecked();
	await firstCheckbox.click();
	await expect(firstCheckbox).toBeChecked();

	// Wait for auto-save to finish
	await expect(page.getByText('Saved', { exact: true })).toBeVisible({ timeout: 5000 });

	// 5. Open user menu in sidebar, toggle Dark mode, and verify persistence across reload
	await page.getByRole('button', { name: /Test Writer/ }).click();
	await page.getByRole('group', { name: 'Color theme' }).getByRole('button', { name: 'Dark' }).click();
	await expect(page.locator('html')).toHaveClass(/dark/);

	await page.reload();
	await expect(page.locator('html')).toHaveClass(/dark/);
	await expect(page.getByText('Sprint Plan').first()).toBeVisible();

	// 6. Soft-delete note -> expand Recently Deleted -> Recover
	await page.getByText('Sprint Plan').first().click();
	await page.getByRole('button', { name: 'Delete note' }).click();
	await expect(page.getByText('Moved to Recently Deleted')).toBeVisible();

	await page.getByRole('button', { name: /Recently Deleted/ }).click();
	await expect(page.getByText('Sprint Plan').first()).toBeVisible();
	await page.getByText('Sprint Plan').first().click();
	await page.getByRole('button', { name: 'Recover Note' }).click();
	await expect(page.getByText('Note recovered')).toBeVisible();

	await expect(page.getByRole('tree', { name: 'Folders' }).getByText('Sprint Plan')).toBeVisible();
});
