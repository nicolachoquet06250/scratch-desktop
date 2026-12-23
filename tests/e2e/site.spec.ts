import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'

const releases = 'https://api.github.com/repos/nicolachoquet06250/scratch-desktop/releases/latest'
const cdn = 'https://cdn.jsdelivr.net/gh/nicolachoquet06250/scratch-desktop@'
const editor = (page: Page) => page.frameLocator('iframe').locator('scratch-editor')

test('le vrai composant CDN exporte un SB3 et restaure une modification locale', async ({ page }) => {
    test.setTimeout(120000)
    const script = page.waitForResponse(
        (r) => r.url().startsWith(cdn) && r.url().endsWith('/scratch-editor.js') && r.ok(),
        { timeout: 60000 },
    )
    await page.goto('./')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Intégrez Scratch à votre site')
    await expect(page.locator('.art svg')).toHaveCount(2)
    await expect(page.locator('header a[href$="scratch-desktop"]')).toHaveAttribute(
        'href',
        'https://github.com/nicolachoquet06250/scratch-desktop',
    )
    const response = await script
    const downloadButton = page.getByRole('button', { name: 'Télécharger le projet .sb3' })
    await expect(downloadButton).toBeEnabled({ timeout: 60000 })
    const link = page.locator('.version')
    const version = await link.innerText()
    expect(response.url()).toBe(cdn + (version === 'jsDelivr' ? 'latest' : version) + '/scratch-editor.js')
    await expect(editor(page).locator('canvas').first()).toBeVisible()
    await page.getByRole('button', { name: 'Plein écran' }).click()
    await expect(page.locator('#demo')).toHaveClass(/expanded/)
    await page.getByRole('button', { name: 'Réduire' }).click()
    await expect(page.locator('#demo')).not.toHaveClass(/expanded/)
    const pending = page.waitForEvent('download')
    await downloadButton.click()
    const file = await pending
    expect(file.suggestedFilename()).toMatch(/\.sb3$/)
    const archive = unzipSync(await readFile(await file.path()))
    const project = JSON.parse(strFromU8(archive['project.json']))
    expect(Object.values(project.targets[1].blocks)).toContainEqual(
        expect.objectContaining({ opcode: 'event_whenflagclicked' }),
    )

    interface Scratch extends HTMLElement {
        vm: { editingTarget: { setXY(x: number, y: number): void; x: number } }
        saveProject(): Promise<unknown>
    }
    await editor(page).evaluate(async (el) => {
        const scratch = el as Scratch
        scratch.vm.editingTarget.setXY(42, 43)
        await scratch.saveProject()
    })
    await page.reload()
    await expect(downloadButton).toBeEnabled({ timeout: 60000 })
    expect(await editor(page).evaluate((el) => (el as Scratch).vm.editingTarget.x)).toBe(42)
})

test('après un refus GitHub et une panne CDN, Réessayer recharge @latest', async ({ page }) => {
    await page.route(releases, (route) => route.fulfill({ status: 403 }))
    let calls = 0
    await page.route(cdn + 'latest/scratch-editor.js', (route) => {
        if (++calls === 1) return route.abort()
        return route.fulfill({
            contentType: 'application/javascript',
            body: `
            customElements.define('scratch-editor',class extends HTMLElement {
                connectedCallback(){
                    this.dispatchEvent(new CustomEvent('scratch-ready',{detail:{loadedFromDb:true}}))
                }
            })
        `,
        })
    })
    await page.goto('./')
    await page.getByRole('button', { name: 'Réessayer' }).click()
    await expect(page.getByRole('link', { name: 'jsDelivr' })).toHaveAttribute('href', /releases\/latest$/)
    await expect(page.getByRole('status')).toHaveCount(0)
    expect(calls).toBe(2)
})

test('navigation mobile, exemples copiables et référence API', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.setViewportSize({ width: 375, height: 812 })
    await page.route(releases, (route) => route.fulfill({ json: { tag_name: 'v9.8.7' } }))
    await page.route(cdn + 'v9.8.7/scratch-editor.js', (route) => route.abort())
    await page.route(cdn + 'latest/scratch-editor.js', (route) => route.abort())
    await page.goto('./')
    await page.getByRole('link', { name: 'Voir le code' }).click()
    await expect(page).toHaveURL(/#integration$/)
    for (const name of ['Vue', 'React', 'HTML']) {
        await page.getByRole('button', { name, exact: true }).click()
        await page.getByRole('button', { name: 'Copier' }).click()
        await expect(page.getByText('Copié !', { exact: true })).toBeVisible()
        const text = await page.evaluate(() => navigator.clipboard.readText())
        expect(text).toContain(cdn + 'latest/scratch-editor.js')
        expect(text).toBe(await page.locator('pre code').textContent())
    }
    await page.getByRole('link', { name: 'API', exact: true }).click()
    await page.getByText('Méthodes', { exact: true }).click()
    await expect(page.getByText('downloadSb3()', { exact: true })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
})
