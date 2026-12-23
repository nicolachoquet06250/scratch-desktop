import { expect, it, vi } from 'vitest'
import { bundle, latestRelease } from '../../src/release'

it('construit les URL jsDelivr avec et sans tag', () => {
    const prefix = 'https://cdn.jsdelivr.net/gh/nicolachoquet06250/scratch-desktop@'
    expect(bundle()).toBe(prefix + 'latest/scratch-editor.js')
    expect(bundle('v1.2.3')).toBe(prefix + 'v1.2.3/scratch-editor.js')
})

it.each([
    ['v5.1.0', 'v5.1.0'],
    ['3.5.7', '3.5.7'],
    ['v4.0.0-beta', 'latest'],
    ['../other', 'latest'],
    [null, 'latest'],
    [42, 'latest'],
])('valide le tag %j', async (tag_name, expected) => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ tag_name }))
    vi.stubGlobal('fetch', fetch)
    expect(await latestRelease()).toBe(expected)
    expect(fetch).toHaveBeenCalledWith(
        'https://api.github.com/repos/nicolachoquet06250/scratch-desktop/releases/latest',
        expect.objectContaining({ cache: 'no-store' }),
    )
})

it('utilise latest si le quota est épuisé, la réponse invalide ou le réseau coupé', async () => {
    vi.stubGlobal(
        'fetch',
        vi
            .fn()
            .mockResolvedValueOnce(new Response('', { status: 429 }))
            .mockResolvedValueOnce(new Response('oops'))
            .mockRejectedValueOnce(new Error('offline')),
    )
    for (let i = 0; i < 3; i++) expect(await latestRelease()).toBe('latest')
})
