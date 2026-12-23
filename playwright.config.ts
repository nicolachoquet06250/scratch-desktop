import { existsSync } from 'node:fs'
import { chromium, defineConfig } from '@playwright/test'

const basePath = (process.env.BASE_PATH || '/').replace(/\/$/, '') + '/'
const baseURL = new URL(basePath, 'http://127.0.0.1:4397').href
const systemChromium = '/usr/bin/chromium'
const executablePath =
    process.env.CHROMIUM_PATH ??
    (!existsSync(chromium.executablePath()) && existsSync(systemChromium) ? systemChromium : undefined)

export default defineConfig({
    testDir: './tests/e2e',
    forbidOnly: true,
    use: {
        baseURL,
        trace: 'retain-on-failure',
        launchOptions: {
            executablePath,
            args: ['--use-gl=angle', '--use-angle=swiftshader'],
        },
    },
    webServer: {
        command: 'node tests/e2e/server.mjs',
        url: baseURL,
        timeout: 90000,
    },
})
