<script setup lang="ts">
import { ref } from 'vue'
import { Copy, Check, ChevronDown } from '@lucide/vue'
import { bundle } from '../release'

const element = '<scratch-editor project-id="demo" locale="fr" style="height: 720px"></scratch-editor>'
const snippets = {
    HTML: '<script src="' + bundle() + '" defer><' + '/script>\n\n' + element,
    Vue:
        `<script setup lang="ts">
import { onMounted } from 'vue'

onMounted(() => {
  if (customElements.get('scratch-editor')) return
  const script = document.createElement('script')
  script.src = '${bundle()}'
  document.head.appendChild(script)
})
<` +
        `/script>

<template>
  <component is="scratch-editor" project-id="demo" locale="fr" style="height: 720px" />
</template>`,
    React: `import { createElement, useEffect } from 'react'

export default function Editor() {
  useEffect(() => {
    if (document.querySelector('script[src="${bundle()}"]')) return
    const script = document.createElement('script')
    script.src = '${bundle()}'
    document.head.appendChild(script)
  }, [])

  return createElement('scratch-editor', {
    'project-id': 'demo', locale: 'fr', style: { height: '720px' }
  })
}`,
}
const sections = [
    [
        'Attributs',
        [
            [
                'project-id',
                'Identifiant du projet à restaurer et à enregistrer dans IndexedDB sur cet appareil.',
            ],
            ['locale', 'Langue de l’éditeur, par exemple fr ou en.'],
            [
                'autosave',
                'Sauvegarde automatique avec un identifiant de projet. Utilisez "false" pour la désactiver.',
            ],
            [
                'show-import-export',
                'Utilisez "false" pour masquer les boutons. Le glisser-déposer reste disponible.',
            ],
        ],
    ],
    [
        'Méthodes',
        [
            ['saveProject()', 'Enregistre le projet dans le navigateur.'],
            ['loadProject(id)', 'Ouvre un projet local par son identifiant.'],
            ['importSb3(blob)', 'Remplace le projet courant par le fichier fourni.'],
            ['exportSb3()', 'Renvoie le projet sous forme de Blob.'],
            ['downloadSb3()', 'Télécharge un fichier .sb3.'],
        ],
    ],
    [
        'Événements',
        [
            [
                'scratch-ready',
                'L’éditeur est prêt. event.detail.loadedFromDb indique si un projet a été restauré.',
            ],
            ['scratch-change', 'Le projet a été modifié.'],
            ['scratch-save', 'La sauvegarde locale est terminée.'],
            ['scratch-error', 'Une erreur est disponible dans event.detail.error.'],
        ],
    ],
] as const
const tab = ref<keyof typeof snippets>('HTML')
const status = ref('Copier')
let timer: number
function selectTab(name: keyof typeof snippets) {
    tab.value = name
    status.value = 'Copier'
}
async function copy() {
    clearTimeout(timer)
    try {
        await navigator.clipboard.writeText(snippets[tab.value])
        status.value = 'Copié !'
    } catch {
        const range = document.createRange()
        range.selectNodeContents(document.querySelector('pre code')!)
        window.getSelection()?.removeAllRanges()
        window.getSelection()?.addRange(range)
        status.value = 'Ctrl/Cmd + C'
    }
    timer = window.setTimeout(() => {
        status.value = 'Copier'
    }, 2500)
}
</script>
<template>
    <div class="wrap docs">
        <section id="integration">
            <h2>Code d’intégration</h2>
            <p>
                Choisissez votre environnement et copiez cet exemple. jsDelivr résout
                <code>@latest</code> vers la dernière version stable disponible sur le CDN.
            </p>
            <div class="snippet">
                <div class="tabs">
                    <button
                        v-for="(_, name) in snippets"
                        :key="name"
                        :aria-pressed="tab === name"
                        @click="selectTab(name)"
                    >
                        {{ name }}
                    </button>
                    <button aria-live="polite" @click="copy">
                        <component :is="status === 'Copié !' ? Check : Copy" :size="16" />{{ status }}
                    </button>
                </div>
                <pre tabindex="0"><code>{{ snippets[tab] }}</code></pre>
            </div>
            <p>
                Prévoyez une seule instance par page. Le projet reste dans le navigateur de chaque visiteur.
                Utilisez l’export .sb3 pour le transférer sur un autre appareil.
            </p>
        </section>
        <section id="api">
            <h2>Référence API</h2>
            <details v-for="[title, items] in sections" :key="title">
                <summary>{{ title }}<ChevronDown :size="20" /></summary>
                <dl>
                    <template v-for="[key, text] in items" :key="key">
                        <dt>
                            <code>{{ key }}</code>
                        </dt>
                        <dd>{{ text }}</dd>
                    </template>
                </dl>
            </details>
        </section>
    </div>
</template>
<style scoped>
.docs {
    max-width: 900px;
    margin-bottom: 85px;
}
section {
    padding-top: 72px;
}
h2 {
    margin-bottom: 20px;
}
p,
dl {
    color: var(--muted);
    line-height: 1.65;
}
code {
    color: var(--accent);
    font-size: 0.95em;
}
.snippet {
    margin: 24px 0;
    background: light-dark(#20213b, #19192d);
    border: 1px solid light-dark(transparent, var(--border));
    border-radius: 16px;
    overflow: hidden;
}
.tabs,
summary,
button {
    display: flex;
    align-items: center;
}
.tabs {
    padding: 0 18px;
    border-bottom: 1px solid #ffffff26;
    gap: 14px;
}
button {
    color: #cacbe3;
    font-size: 15px;
    gap: 7px;
    padding: 16px 6px;
    font-weight: 650;
}
button:last-child {
    margin-left: auto;
}
button[aria-pressed='true'] {
    color: white;
    box-shadow: inset 0 -3px #ab93ff;
}
.tabs button:hover {
    color: white;
}
pre {
    margin: 0;
    padding: 24px;
    line-height: 1.75;
    overflow: auto;
}
pre code {
    color: #eeedff;
}
details {
    border-bottom: 1px solid var(--border);
}
summary {
    cursor: pointer;
    justify-content: space-between;
    font-size: 19px;
    padding: 21px 0;
    font-weight: 700;
}
summary::-webkit-details-marker {
    display: none;
}
details[open] svg {
    transform: rotate(180deg);
}
dl {
    display: grid;
    grid-template-columns: 210px 1fr;
    gap: 16px;
    margin: 0 0 24px;
}
dd {
    margin: 0;
}
@media (max-width: 620px) {
    dl {
        grid-template-columns: 1fr;
        gap: 4px;
    }
    dd {
        margin-bottom: 12px;
    }
    .tabs {
        gap: 6px;
        padding: 0 8px;
    }
    button {
        font-size: 13px;
        padding: 16px 4px;
    }
    section {
        padding-top: 44px;
    }
}
</style>
