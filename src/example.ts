import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

interface Editor extends Element {
    exportSb3(): Promise<Blob>
    importSb3(data: Uint8Array): Promise<void>
}

// Keep the component's own default costumes and sounds. Only seed an empty project.
export async function addExample(element: Element) {
    const editor = element as Editor
    const files = unzipSync(new Uint8Array(await (await editor.exportSb3()).arrayBuffer()))
    const project = JSON.parse(strFromU8(files['project.json']))
    const sprite = project.targets.find((target: { isStage: boolean }) => !target.isStage)
    if (!sprite || Object.keys(sprite.blocks).length) return
    const block = (opcode: string, parent: string | null, next: string | null, inputs = {}) => ({
        opcode,
        parent,
        next,
        inputs,
        fields: {},
        shadow: false,
        topLevel: !parent,
    })
    sprite.blocks = {
        start: { ...block('event_whenflagclicked', null, 'hello'), x: 65, y: 65 },
        hello: block('looks_sayforsecs', 'start', 'loop', {
            MESSAGE: [1, [10, 'Bonjour !']],
            SECS: [1, [4, '2']],
        }),
        loop: block('control_repeat', 'hello', null, { TIMES: [1, [6, '10']], SUBSTACK: [2, 'walk'] }),
        walk: block('motion_movesteps', 'loop', 'costume', { STEPS: [1, [4, '10']] }),
        costume: block('looks_nextcostume', 'walk', 'pause'),
        pause: block('control_wait', 'costume', null, { DURATION: [1, [5, '0.1']] }),
    }
    files['project.json'] = strToU8(JSON.stringify(project))
    await editor.importSb3(zipSync(files))
}
