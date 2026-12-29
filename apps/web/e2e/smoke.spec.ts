import { expect, test } from '@playwright/test'

test.describe('Phase 1 Smoke: Application Launch & Login Page', () => {
  test('launches in API mode with mocked provider and renders login page cleanly', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (error) => {
      pageErrors.push(error.message)
    })

    // Mock session restore endpoint cleanly so no live backend is required
    await page.route('http://127.0.0.1:8080/v1/auth/me', async (route) => {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Not authenticated' }),
      })
    })

    await page.goto('/#/login')

    await expect(page).toHaveTitle(/vilasat/i)
    await expect(page.getByRole('heading', { name: /every enquiry answered/i })).toBeVisible()
    await expect(page.getByRole('heading', { name: /^sign in$/i })).toBeVisible()
    await expect(page.getByLabel(/work email/i)).toBeVisible()
    await expect(page.getByLabel(/^password$/i)).toBeVisible()
    await expect(page.getByRole('button', { name: /enter workspace/i })).toBeVisible()
    await expect(page.getByText(/your account is authenticated by the organization api/i)).toBeVisible()

    expect(pageErrors).toEqual([])
  })
})
