import { afterEach, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { bundle } from '../../src/release'

const seed = vi.hoisted(() => vi.fn())
vi.mock('../../src/example', () => ({ addExample: seed }))

async function boot() {
    vi.resetModules()
    vi.stubGlobal('Worker', class {})
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ tag_name: 'v2.0.0' })))
    const post = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
    const editor = document.createElement('scratch-editor')
    document.body.append(editor)
    await import('../../src/editor')
    await flushPromises()
    const script = document.head.querySelector('script')!
    expect(script.src).toBe(bundle('v2.0.0'))
    return { editor, script, post }
}
afterEach(() => {
    document.body.replaceChildren()
    document.head.querySelectorAll('script').forEach((s) => s.remove())
    seed.mockReset()
})
it('annonce la version et signale les erreurs du composant', async () => {
    const { script, post, editor } = await boot()
    vi.spyOn(customElements, 'get').mockReturnValue(class extends HTMLElement {})
    script.dispatchEvent(new Event('load'))
    expect(post).toHaveBeenCalledWith({ state: 'version', version: 'v2.0.0' }, location.origin)
    editor.dispatchEvent(new Event('scratch-error'))
    expect(post).toHaveBeenLastCalledWith({ state: 'error' }, location.origin)
})
it('détecte un script qui ne déclare pas le composant', async () => {
    const { script, post } = await boot()
    script.dispatchEvent(new Event('load'))
    expect(post).toHaveBeenCalledWith({ state: 'error' }, location.origin)
})
it('essaie latest une fois puis notifie la panne', async () => {
    const { script, post } = await boot()
    script.dispatchEvent(new Event('error'))
    const fallback = document.head.querySelectorAll('script')[1]
    expect(fallback.src).toBe(bundle())
    expect(post).not.toHaveBeenCalled()
    const create = vi.fn().mockReturnValue('blob:worker')
    vi.stubGlobal(
        'URL',
        class extends URL {
            static createObjectURL = create
        },
    )
    new Worker('/extension-worker.js')
    expect(await create.mock.calls[0][0].text()).toContain('@latest/extension-worker.js')
    fallback.dispatchEvent(new Event('error'))
    expect(post).toHaveBeenCalledWith({ state: 'error' }, location.origin)
    expect(document.scripts.length).toBe(2)
})
it.each([true, false])('initialise une seule fois, restauration = %s', async (loadedFromDb) => {
    const { editor, post } = await boot()
    for (let i = 0; i < 2; i++)
        editor.dispatchEvent(new CustomEvent('scratch-ready', { detail: { loadedFromDb } }))
    await flushPromises()
    expect(seed).toHaveBeenCalledTimes(loadedFromDb ? 0 : 1)
    expect(post).toHaveBeenCalledExactlyOnceWith({ state: 'ready' }, location.origin)
})
it('la panne de l’exemple laisse la démo disponible', async () => {
    const { editor, post } = await boot()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = new Error('invalid archive')
    seed.mockRejectedValueOnce(error)
    editor.dispatchEvent(new CustomEvent('scratch-ready', { detail: { loadedFromDb: false } }))
    await flushPromises()
    expect(warn).toHaveBeenCalledWith('Exemple indisponible', error)
    expect(post).toHaveBeenCalledWith({ state: 'ready' }, location.origin)
})
