import { expect, it, vi } from 'vitest'
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import { addExample } from '../../src/example'

function makeEditor(sprites: object[]) {
    const data = zipSync({
        'project.json': strToU8(JSON.stringify({ targets: [{ isStage: true, blocks: {} }, ...sprites] })),
        'cat.svg': strToU8('<svg/>'),
    })
    return Object.assign(document.createElement('scratch-editor'), {
        exportSb3: async () => new Blob([Uint8Array.from(data)]),
        importSb3: vi.fn<(bytes: Uint8Array) => Promise<void>>().mockResolvedValue(undefined),
    })
}
it('ajoute une séquence exécutable sans perdre les médias ni modifier la scène', async () => {
    const editor = makeEditor([{ isStage: false, blocks: {} }])
    await addExample(editor)
    expect(editor.importSb3).toHaveBeenCalledOnce()
    const files = unzipSync(editor.importSb3.mock.calls[0][0])
    expect(strFromU8(files['cat.svg'])).toBe('<svg/>')
    const [stage, { blocks }] = JSON.parse(strFromU8(files['project.json'])).targets
    expect(stage.blocks).toEqual({})
    expect(blocks.start).toMatchObject({ topLevel: true, opcode: 'event_whenflagclicked', next: 'hello' })
    expect(blocks.hello.inputs.MESSAGE).toEqual([1, [10, 'Bonjour !']])
    expect(blocks.loop.inputs.SUBSTACK).toEqual([2, 'walk'])
    expect(blocks.pause.next).toBeNull()
    for (const [id, block] of Object.entries<{ next: string | null }>(blocks)) {
        if (block.next) expect(blocks[block.next].parent).toBe(id)
    }
})
it('préserve les projets sans sprite ou déjà programmés', async () => {
    for (const editor of [makeEditor([]), makeEditor([{ blocks: { existing: {} } }])]) {
        await addExample(editor)
        expect(editor.importSb3).not.toHaveBeenCalled()
    }
})
