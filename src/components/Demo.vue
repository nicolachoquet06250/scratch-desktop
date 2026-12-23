<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { Maximize, Minimize, Download, LoaderCircle, RotateCw } from '@lucide/vue'
import { github } from '../release'

const src = import.meta.env.BASE_URL.replace(/\/$/, '') + '/editor/'
const frame = ref<HTMLIFrameElement>()
const panel = ref<HTMLElement>()
const state = ref('loading')
const version = ref('')
const expanded = ref(false)
const scale = ref(1)
const retry = ref(0)
const warning = ref('')
let timer: number
let observer: ResizeObserver
function resize() {
    const width = panel.value!.clientWidth
    scale.value = Math.min(1, width / 1080)
}
function message(event: MessageEvent) {
    if (event.origin !== location.origin || event.source !== frame.value?.contentWindow) return
    const data = event.data
    if (data?.state === 'version') version.value = data.version
    if (data?.state === 'ready' || data?.state === 'error') {
        window.clearTimeout(timer)
        if (state.value === 'ready' && data.state === 'error')
            warning.value = 'Opération impossible. Vérifiez le stockage de votre navigateur.'
        else state.value = data.state
    }
}
function begin() {
    state.value = 'loading'
    version.value = ''
    timer = window.setTimeout(() => {
        state.value = 'error'
    }, 60000)
    retry.value++
}
async function download() {
    const editor = frame.value?.contentDocument?.querySelector('scratch-editor') as
        (Element & { downloadSb3(): Promise<string> }) | null
    try {
        await editor?.downloadSb3()
    } catch {
        warning.value = 'Export impossible. Réessayez.'
    }
}
function fullscreenChanged() {
    expanded.value = document.fullscreenElement === panel.value
}
async function toggle() {
    if (document.fullscreenElement) return document.exitFullscreen()
    if (!expanded.value && panel.value?.requestFullscreen) {
        try {
            await panel.value.requestFullscreen()
            return
        } catch {
            /* use viewport */
        }
    }
    expanded.value = !expanded.value
}
onMounted(() => {
    window.addEventListener('message', message)
    document.addEventListener('fullscreenchange', fullscreenChanged)
    observer = new ResizeObserver(resize)
    observer.observe(panel.value!)
    resize()
    begin()
})
onUnmounted(() => {
    observer.disconnect()
    clearTimeout(timer)
    document.removeEventListener('fullscreenchange', fullscreenChanged)
    window.removeEventListener('message', message)
})
</script>
<template>
    <section id="demo" ref="panel" class="wrap panel" :class="{ expanded }" aria-label="Démo interactive">
        <div class="toolbar">
            <div class="caption"><i :class="state"></i>Démo interactive</div>
            <a
                v-if="version"
                class="version"
                :href="github + '/releases/' + (version === 'latest' ? 'latest' : 'tag/' + version)"
                target="_blank"
                rel="noopener"
                >{{ version === 'latest' ? 'jsDelivr' : version }}</a
            >
            <button
                class="export"
                :disabled="state !== 'ready'"
                @click="download"
                aria-label="Télécharger le projet .sb3"
            >
                <Download :size="17" /><span>Exporter .sb3</span>
            </button>
            <button @click="toggle" :aria-label="expanded ? 'Réduire' : 'Plein écran'">
                <component :is="expanded ? Minimize : Maximize" :size="17" /><span>{{
                    expanded ? 'Réduire' : 'Plein écran'
                }}</span>
            </button>
        </div>
        <div class="viewport" :style="{ '--scale': scale }">
            <iframe
                ref="frame"
                v-if="retry"
                :key="retry"
                :src="src"
                title="Éditeur Scratch interactif en français"
                allow="fullscreen"
            ></iframe>
            <div v-if="state !== 'ready'" class="overlay" role="status">
                <template v-if="state === 'loading'"
                    ><LoaderCircle class="spin" /> Chargement de l’éditeur Scratch…</template
                >
                <template v-else
                    >Impossible de charger l’éditeur.<button class="button" @click="begin">
                        <RotateCw :size="16" /> Réessayer
                    </button></template
                >
            </div>
            <button v-if="warning" class="warning" @click="warning = ''">{{ warning }} ×</button>
        </div>
    </section>
</template>
<style scoped>
.panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 20px;
    overflow: hidden;
    box-shadow:
        0 12px 40px #41299210,
        0 2px 6px #3023790a;
    scroll-margin: 20px;
}
.toolbar,
.caption,
button {
    display: flex;
    align-items: center;
}
.toolbar {
    height: 62px;
    padding: 0 20px 0 24px;
    gap: 12px;
}
.caption {
    font:
        850 18px 'Nunito Variable',
        sans-serif;
    gap: 12px;
}
i {
    border-radius: 50%;
    width: 10px;
    height: 10px;
    background: #ffb632;
}
i.ready {
    background: #1dbe84;
    box-shadow: 0 0 0 4px light-dark(#e3faf0, #19433f);
}
i.error {
    background: tomato;
}
.version {
    color: var(--accent);
    background: light-dark(#f1edff, #372e5c);
    border-radius: 7px;
    padding: 4px 9px;
    font-size: 13px;
    font-weight: 700;
}
button {
    color: var(--control);
    font-size: 14px;
    gap: 8px;
    font-weight: 650;
    padding: 9px 5px;
}
button:disabled {
    opacity: 0.5;
}
.export {
    margin-left: auto;
}
.export:after {
    content: '';
    height: 19px;
    border-right: 1px solid var(--border);
    margin-left: 10px;
}
.viewport {
    height: calc(714px * var(--scale));
    position: relative;
    background: var(--tint);
    overflow: hidden;
}
iframe {
    border: 0;
    width: calc(100% / var(--scale));
    height: calc(100% / var(--scale));
    transform: scale(var(--scale));
    transform-origin: top left;
}
.overlay {
    position: absolute;
    inset: 0;
    display: flex;
    gap: 15px;
    align-items: center;
    justify-content: flex-start;
    padding-top: min(120px, 12%);
    flex-direction: column;
    background: linear-gradient(light-dark(#f3f1ff, #23213d), var(--tint));
    color: var(--muted);
}
.warning {
    position: absolute;
    bottom: 10px;
    left: 10px;
    background: var(--surface);
    padding: 10px;
    border-radius: 8px;
}
.spin {
    animation: spin 1s linear infinite;
    color: var(--purple);
}
@keyframes spin {
    to {
        transform: rotate(360deg);
    }
}
.expanded,
.panel:fullscreen {
    position: fixed;
    inset: 0;
    z-index: 10;
    width: 100%;
    height: 100dvh;
    border: 0;
    border-radius: 0;
    max-width: none;
    display: flex;
    flex-direction: column;
}
.expanded .viewport,
.panel:fullscreen .viewport {
    flex: 1;
    overflow: auto;
}
.expanded iframe,
.panel:fullscreen iframe {
    min-height: 640px;
}
@media (max-width: 680px) {
    button span {
        display: none;
    }
    .toolbar {
        padding: 0 12px;
        height: 52px;
        gap: 8px;
    }
    .caption {
        font-size: 15px;
        gap: 8px;
    }
    .version {
        font-size: 11px;
        padding: 3px 6px;
    }
    .export:after {
        display: none;
    }
    .panel {
        border-radius: 12px;
    }
    .expanded .viewport {
        --scale: 1 !important;
    }
    .expanded iframe {
        min-width: 1080px;
    }
    .overlay {
        font-size: 14px;
    }
}
</style>
