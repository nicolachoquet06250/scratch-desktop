import { nextTick } from 'vue'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import ThemeSwitch from '../../src/components/ThemeSwitch.vue'

enableAutoUnmount(afterEach)
afterEach(() => {
    delete document.documentElement.dataset.theme
    localStorage.clear()
})

it('sélectionne Système par défaut et mémorise chaque choix', async () => {
    const control = mount(ThemeSwitch)
    expect(control.get('input:checked').attributes('aria-label')).toBe('Système')
    for (const mode of ['dark', 'light', 'system']) {
        await control.get('input[value="' + mode + '"]').setValue()
        expect(control.get('input:checked').attributes('value')).toBe(mode)
        expect(document.documentElement.dataset.theme).toBe(mode)
        expect(localStorage.getItem('scratch-embed-theme')).toBe(mode)
    }
})

it.each(['light', 'dark'])('reflète le thème %s appliqué avant le premier affichage', async (mode) => {
    document.documentElement.dataset.theme = mode
    const control = mount(ThemeSwitch)
    await nextTick()
    expect(control.get('input:checked').attributes('value')).toBe(mode)
})

it('change le thème même quand le stockage est bloqué', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('Denied', 'SecurityError')
    })
    const control = mount(ThemeSwitch)
    await control.get('input[value="dark"]').setValue()
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem('scratch-embed-theme')).toBeNull()
})
