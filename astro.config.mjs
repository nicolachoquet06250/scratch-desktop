import { defineConfig } from 'astro/config'
import vue from '@astrojs/vue'

export default defineConfig({
    site: 'https://nicolachoquet06250.github.io/scratch-desktop/',
    integrations: [vue()],
    devToolbar: { enabled: false },
    base: process.env.BASE_PATH || '/',
})
