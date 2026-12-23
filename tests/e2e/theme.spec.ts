import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
    // The theme is independent of the remote editor.
    await page.route('**/editor/', route => route.fulfill({ contentType: 'text/html', body: '<body></body>' }))
})

test('le thème suit le système, sauf choix explicite, y compris après rechargement', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.goto('./')
    const system = page.getByRole('radio', { name: 'Système' })
    const dark = page.getByRole('radio', { name: 'Sombre' })
    const light = page.getByRole('radio', { name: 'Clair' })
    const background = () => page.locator('body').evaluate(el => getComputedStyle(el).backgroundColor)
    await expect(system).toBeChecked()
    const night = await background()
    await page.emulateMedia({ colorScheme: 'light' })
    await expect.poll(background).not.toBe(night)
    const day = await background()
    await dark.check()
    await expect.poll(background).toBe(night)
    await page.reload()
    await expect(dark).toBeChecked()
    await expect.poll(background).toBe(night)
    await page.emulateMedia({ colorScheme: 'dark' })
    await light.check()
    await expect.poll(background).toBe(day)
    await light.press('ArrowRight')
    await expect(system).toBeChecked()
    await expect.poll(background).toBe(night)
    await page.reload()
    await expect(system).toBeChecked()
    await page.emulateMedia({ colorScheme: 'light' })
    await expect.poll(background).toBe(day)
})

test('sur mobile le sélecteur reste accessible sans stockage local', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 })
    await page.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', {
            get() { throw new DOMException('Denied', 'SecurityError') },
        })
    })
    await page.goto('./')
    await expect(page.getByRole('radio', { name: 'Système' })).toBeChecked()
    await page.getByRole('radio', { name: 'Sombre' }).check()
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})
