import { mount, flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Demo from '../../src/components/Demo.vue'

async function setup() {
    vi.useFakeTimers()
    const disconnect = vi.fn()
    let resize!: () => void
    vi.stubGlobal(
        'ResizeObserver',
        class {
            constructor(callback: () => void) {
                resize = callback
            }
            observe() {}
            disconnect = disconnect
        },
    )
    const demo = mount(Demo, { attachTo: document.body })
    await nextTick()
    const frame = () => demo.get('iframe').element as HTMLIFrameElement
    const send = async (
        state: string,
        version?: string,
        origin = location.origin,
        source = frame().contentWindow,
    ) => {
        window.dispatchEvent(new MessageEvent('message', { source, origin, data: { state, version } }))
        await nextTick()
    }
    const full = demo.get('.toolbar button:last-child')
    return { demo, frame, send, full, resize, disconnect }
}
afterEach(() => {
    vi.useRealTimers()
    document.body.replaceChildren()
})
it('accepte les messages de son iframe uniquement et arrête le délai une fois prête', async () => {
    const { demo, send, resize, disconnect } = await setup()
    const button = demo.get('.export')
    expect(button.attributes('disabled')).toBeDefined()
    await send('ready', undefined, 'https://other.invalid')
    await send('ready', undefined, location.origin, null)
    await send('unknown')
    expect(demo.get('[role=status]').text()).toContain('Chargement')
    await send('version', 'v1.2.3')
    expect(demo.get('.version').attributes('href')).toMatch(/releases\/tag\/v1.2.3$/)
    await send('ready')
    await vi.advanceTimersByTimeAsync(61000)
    expect(demo.find('[role=status]').exists()).toBe(false)
    expect(button.attributes('disabled')).toBeUndefined()
    Object.defineProperty(demo.element, 'clientWidth', { value: 540 })
    resize()
    await nextTick()
    expect(demo.get('.viewport').attributes('style')).toContain('--scale: 0.5')
    await send('error')
    expect(demo.get('.warning').text()).toContain('stockage')
    await demo.get('.warning').trigger('click')
    expect(demo.find('.warning').exists()).toBe(false)
    demo.unmount()
    expect(disconnect).toHaveBeenCalledOnce()
})
it('remplace la frame après expiration et permet de réessayer après une erreur', async () => {
    const { demo, frame, send } = await setup()
    const old = frame()
    await vi.advanceTimersByTimeAsync(60000)
    expect(demo.get('.overlay').text()).toContain('Impossible')
    await demo.get('.overlay button').trigger('click')
    expect(frame()).not.toBe(old)
    await send('version', 'latest')
    expect(demo.get('.version').text()).toBe('jsDelivr')
    expect(demo.get('.version').attributes('href')).toMatch(/releases\/latest$/)
    await send('error')
    expect(demo.get('.overlay button').text()).toBe('Réessayer')
    demo.unmount()
})
it('transmet la demande de téléchargement et affiche les erreurs', async () => {
    const { demo, frame, send } = await setup()
    const doc = frame().contentDocument!
    const downloadSb3 = vi.fn().mockResolvedValueOnce('ok.sb3').mockRejectedValueOnce(new Error())
    const element = doc.createElement('scratch-editor')
    Object.assign(element, { downloadSb3 })
    ;(doc.body ?? doc).appendChild(element)
    await send('ready')
    await demo.get('.export').trigger('click')
    await flushPromises()
    expect(downloadSb3).toHaveBeenCalledOnce()
    expect(demo.find('.warning').exists()).toBe(false)
    await demo.get('.export').trigger('click')
    await flushPromises()
    expect(demo.get('.warning').text()).toContain('Export impossible')
    demo.unmount()
})
it('synchronise le plein écran natif avec le navigateur', async () => {
    const { demo, full } = await setup()
    const request = vi.fn().mockResolvedValue(undefined)
    Object.assign(demo.element, { requestFullscreen: request })
    const exit = vi.fn()
    Object.assign(document, { exitFullscreen: exit })
    await full.trigger('click')
    expect(request).toHaveBeenCalledOnce()
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: demo.element })
    document.dispatchEvent(new Event('fullscreenchange'))
    await nextTick()
    expect(full.text()).toBe('Réduire')
    await full.trigger('click')
    expect(exit).toHaveBeenCalledOnce()
    Reflect.deleteProperty(document, 'fullscreenElement')
    Reflect.deleteProperty(document, 'exitFullscreen')
    demo.unmount()
})
it('utilise le mode agrandi en cas de refus du plein écran', async () => {
    const { demo, full } = await setup()
    Object.assign(demo.element, { requestFullscreen: vi.fn().mockRejectedValue(new Error()) })
    await full.trigger('click')
    await flushPromises()
    expect(demo.classes()).toContain('expanded')
    await full.trigger('click')
    expect(full.text()).toBe('Plein écran')
    demo.unmount()
})
