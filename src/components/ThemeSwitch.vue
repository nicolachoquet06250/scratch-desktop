<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Sun, Monitor, Moon } from '@lucide/vue'

const modes = [
    { id: 'light', label: 'Clair', icon: Sun },
    { id: 'system', label: 'Système', icon: Monitor },
    { id: 'dark', label: 'Sombre', icon: Moon },
] as const
type Mode = (typeof modes)[number]['id']
const current = ref<Mode>('system')

onMounted(() => {
    const theme = document.documentElement.dataset.theme
    if (theme === 'light' || theme === 'dark') current.value = theme
})

function select(mode: Mode) {
    current.value = mode
    document.documentElement.dataset.theme = mode
    try {
        localStorage.setItem('scratch-embed-theme', mode)
    } catch {
        // Keep the choice for this page when browser storage is disabled.
    }
}
</script>

<template>
    <div class="themes" role="radiogroup" aria-label="Thème du site">
        <label v-for="mode in modes" :key="mode.id" :title="mode.label">
            <input
                type="radio"
                name="theme"
                :value="mode.id"
                :checked="current === mode.id"
                :aria-label="mode.label"
                @change="select(mode.id)"
            />
            <component :is="mode.icon" aria-hidden="true" :size="17" />
        </label>
    </div>
</template>

<style scoped>
.themes {
    display: flex;
    padding: 3px;
    background: var(--tint);
    color: var(--muted);
    border: 1px solid var(--border);
    border-radius: 12px;
}
label {
    display: grid;
    place-items: center;
    width: 34px;
    height: 32px;
    position: relative;
    border-radius: 8px;
}
input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: pointer;
}
label:hover {
    color: var(--purple);
}
label:has(:checked) {
    color: var(--accent);
    background: light-dark(white, #493875);
    box-shadow: 0 1px 4px #17102c26;
}
label:has(:focus-visible) {
    outline: 2px solid var(--purple);
    outline-offset: 1px;
}
</style>
