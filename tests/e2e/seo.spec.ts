import { expect, test } from '@playwright/test'

const canonical = 'https://nicolachoquet06250.github.io/scratch-desktop/'

test.use({ javaScriptEnabled: false })

test('les robots et les réseaux sociaux reçoivent le HTML complet sans JavaScript', async ({
    page,
    request,
}) => {
    await page.goto('./')
    const meta = (key: string) =>
        page.locator(`meta[name="${key}"], meta[property="${key}"]`).getAttribute('content')
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', canonical)
    expect(await meta('og:url')).toBe(canonical)
    expect(await meta('og:locale')).toBe('fr_FR')
    expect(await meta('twitter:card')).toBe('summary_large_image')
    const description = await meta('description')
    expect(description).toContain('Scratch')
    for (const prefix of ['og', 'twitter']) {
        expect(await meta(prefix + ':title')).toBe(await page.title())
        expect(await meta(prefix + ':description')).toBe(description)
        expect(await meta(prefix + ':image')).toBe(canonical + 'og-scratch-embed.png')
        expect(await meta(prefix + ':image:alt')).toContain('Scratch Embed')
    }
    const schema = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!)
    expect(schema).toMatchObject({ '@type': 'WebApplication', url: canonical, description })
    const image = await request.get('./og-scratch-embed.png')
    expect(image.headers()['content-type']).toContain('image/png')
    const png = await image.body()
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630])
    for (const rel of ['icon', 'apple-touch-icon', 'manifest']) {
        const path = await page.locator(`link[rel="${rel}"]`).getAttribute('href')
        const resource = await request.get(path!)
        expect(resource.ok()).toBe(true)
        if (rel === 'manifest') {
            for (const icon of (await resource.json()).icons) {
                expect((await request.get(icon.src)).headers()['content-type']).toContain('image/png')
            }
        }
    }
})

test('le sitemap annonce uniquement la vitrine et l’éditeur reste hors index', async ({ page, request }) => {
    const robots = await request.get('./robots.txt')
    expect(await robots.text()).toContain('Sitemap: ' + canonical + 'sitemap.xml')
    const sitemap = await request.get('./sitemap.xml')
    expect(sitemap.headers()['content-type']).toContain('xml')
    expect((await sitemap.text()).match(/<loc>.*?<\/loc>/g)).toEqual(['<loc>' + canonical + '</loc>'])
    await page.goto('./editor/')
    await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'noindex')
})
