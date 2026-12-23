export const repo = 'nicolachoquet06250/scratch-desktop'
export const github = 'https://github.com/' + repo
export const bundle = (ref = 'latest') =>
    'https://cdn.jsdelivr.net/gh/' + repo + '@' + ref + '/scratch-editor.js'

// Resolve at runtime so publishing a release never requires a site rebuild.
export async function latestRelease(): Promise<string> {
    try {
        const response = await fetch('https://api.github.com/repos/' + repo + '/releases/latest', {
            cache: 'no-store',
            signal: AbortSignal.timeout(4500),
        })
        if (response.ok) {
            const { tag_name } = await response.json()
            if (typeof tag_name === 'string' && /^v?\d+\.\d+\.\d+$/.test(tag_name)) return tag_name
        }
    } catch {
        // The GitHub API may be unavailable or rate-limited.
    }
    return 'latest'
}
