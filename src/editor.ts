import { bundle, latestRelease } from './release'
import { addExample } from './example'
import { routeWorkers } from './worker'
let scriptUrl: string
routeWorkers(() => scriptUrl)
const editor = document.querySelector('scratch-editor')!
const notify = (state: string, version?: string) =>
    window.parent.postMessage({ state, version }, location.origin)
editor.addEventListener(
    'scratch-ready',
    async (event) => {
        if (!(event as CustomEvent).detail.loadedFromDb) {
            try {
                await addExample(editor)
            } catch (error) {
                console.warn('Exemple indisponible', error)
            }
        }
        notify('ready')
    },
    { once: true },
)
editor.addEventListener('scratch-error', () => notify('error'))
function load(ref: string) {
    const script = document.createElement('script')
    scriptUrl = bundle(ref)
    script.src = scriptUrl
    script.onerror = () => (ref === 'latest' ? notify('error') : load('latest'))
    script.onload = () => {
        if (!customElements.get('scratch-editor')) notify('error')
        else notify('version', ref)
    }
    document.head.appendChild(script)
}
latestRelease().then(load)
