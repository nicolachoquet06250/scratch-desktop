import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
    plugins: [vue()],
    test: {
        environment: 'jsdom',
        include: ['tests/{unit,components}/**/*.test.ts'],
        restoreMocks: true,
        unstubGlobals: true,
        coverage: {
            provider: 'v8',
            include: ['src/**/*.{ts,vue}'],
            reporter: ['text', 'html', 'json-summary'],
            thresholds: { perFile: true, lines: 100, branches: 100, functions: 100, statements: 100 },
        },
    },
})
