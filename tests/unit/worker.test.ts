import { expect, it, vi } from 'vitest'
import { routeWorkers } from '../../src/worker'

it('redirige et réutilise les workers classiques du bundle uniquement', async () => {
    let counter = 0
    const create = vi.fn((_: Blob) => 'blob:worker-' + ++counter)
    vi.stubGlobal(
        'URL',
        class extends URL {
            static createObjectURL = create
        },
    )
    const start = vi.fn()
    vi.stubGlobal(
        'Worker',
        class {
            constructor(...args: unknown[]) {
                start(...args)
            }
        },
    )
    routeWorkers(() => 'https://cdn.jsdelivr.net/gh/a/b@v2/scratch-editor.js')
    new Worker('/app.js')
    new Worker('/extension-worker.js', { type: 'module' })
    expect(start.mock.calls).toEqual([
        ['/app.js', undefined],
        ['/extension-worker.js', { type: 'module' }],
    ])
    expect(create).not.toHaveBeenCalled()
    const path = '/chunks/fetch-worker.aa12.js'
    new Worker(path)
    new Worker(path, { name: 'test' })
    new Worker('/extension-worker.js')
    expect(create).toHaveBeenCalledTimes(2)
    expect(await create.mock.calls[0][0].text()).toBe(
        'importScripts("https://cdn.jsdelivr.net/gh/a/b@v2' + path + '")',
    )
    expect(start).toHaveBeenCalledWith('blob:worker-1', { name: 'test' })
    expect(start).toHaveBeenLastCalledWith('blob:worker-2', undefined)
})
