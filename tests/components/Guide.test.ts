import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import Guide from '../../src/components/Guide.vue'

enableAutoUnmount(afterEach)
afterEach(() => vi.useRealTimers())
it('copie le code exact de chaque onglet et rétablit le libellé', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const guide = mount(Guide)
    const buttons = guide.findAll('button')
    for (const [index, marker] of ['<script src=', 'onMounted', 'useEffect'].entries()) {
        await buttons[index].trigger('click')
        expect(buttons[index].attributes('aria-pressed')).toBe('true')
        const snippet = guide.get('pre code').text()
        expect(snippet).toContain(marker)
        expect(snippet).toContain('@latest/scratch-editor.js')
        await buttons[3].trigger('click')
        await flushPromises()
        expect(writeText).toHaveBeenLastCalledWith(snippet)
        expect(buttons[3].text()).toBe('Copié !')
        await vi.advanceTimersByTimeAsync(2500)
        expect(buttons[3].text()).toBe('Copier')
    }
})
it('sélectionne le code si le presse-papiers est inaccessible', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('refus')) } })
    const guide = mount(Guide, { attachTo: document.body })
    const button = guide.get('[aria-live]')
    await button.trigger('click')
    await flushPromises()
    expect(button.text()).toBe('Ctrl/Cmd + C')
    expect(window.getSelection()?.toString()).toBe(guide.get('pre code').text())
})
it('documente les trois catégories de l’API', () => {
    const guide = mount(Guide)
    expect(guide.findAll('summary').map((s) => s.text())).toEqual(['Attributs', 'Méthodes', 'Événements'])
    expect(guide.get('#api').text()).toContain('scratch-ready')
})
