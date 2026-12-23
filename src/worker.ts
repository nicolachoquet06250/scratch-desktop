// Some nested webpack bundles resolve their classic workers at the host root.
// Workers need a same-origin entry point even when the script lives on jsDelivr.
export function routeWorkers(bundleUrl: () => string) {
    const sources = new Map<string, string>()
    window.Worker = class extends Worker {
        constructor(url: string | URL, options?: WorkerOptions) {
            const path = new URL(url, location.href)
            const worker = path.pathname.match(
                /(?:^|\/)(chunks\/fetch-worker\.[a-f0-9]+\.js|extension-worker\.js)$/,
            )
            if (!worker || options?.type === 'module') {
                super(url, options)
                return
            }
            const target = new URL(worker[1], bundleUrl()).href
            if (!sources.has(target)) {
                const blob = new Blob(['importScripts(' + JSON.stringify(target) + ')'], {
                    type: 'text/javascript',
                })
                sources.set(target, URL.createObjectURL(blob))
            }
            super(sources.get(target)!, options)
        }
    }
}
