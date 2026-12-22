import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

import react from '@vitejs/plugin-react';
import {defineConfig} from 'vite';
import cssInjectedByJs from 'vite-plugin-css-injected-by-js';

const require = createRequire(import.meta.url);
const rootDir = path.dirname(fileURLToPath(import.meta.url));
// The prebuilt GUI bundle and its runtime assets (static/, chunks/,
// libraries/, extension-worker.js) live in the package's dist/.
const guiDist = path.dirname(require.resolve('@scratch/scratch-gui'));
const outDir = path.resolve(rootDir, 'dist/web');

/**
 * Copy the GUI runtime assets next to the bundle, exactly like the old
 * webpack CopyWebpackPlugin patterns, and emit the demo page as
 * index.html pointing at the built bundle. The output directory must be
 * hosted as a whole: the bundle loads chunks/, extension-worker.js and
 * static/ relative to its own URL.
 * @returns {object} Vite plugin.
 */
const copyGuiAssets = () => ({
    name: 'copy-scratch-gui-assets',
    apply: 'build',
    closeBundle () {
        fs.cpSync(path.join(guiDist, 'static'), path.join(outDir, 'static'), {recursive: true});
        fs.cpSync(path.join(guiDist, 'chunks'), path.join(outDir, 'chunks'), {recursive: true});
        // Libraries are flattened into static/libraries (md5ext files).
        const librariesOut = path.join(outDir, 'static/libraries');
        fs.mkdirSync(librariesOut, {recursive: true});
        for (const entry of fs.readdirSync(path.join(guiDist, 'libraries'), {recursive: true})) {
            const from = path.join(guiDist, 'libraries', entry);
            if (fs.statSync(from).isFile()) {
                fs.copyFileSync(from, path.join(librariesOut, path.basename(entry)));
            }
        }
        for (const file of ['extension-worker.js', 'extension-worker.js.map']) {
            const from = path.join(guiDist, file);
            if (fs.existsSync(from)) {
                fs.copyFileSync(from, path.join(outDir, file));
            }
        }
        const demo = fs.readFileSync(path.resolve(rootDir, 'src/web/demo.html'), 'utf8')
            .replace('<script type="module" src="./index.js"></script>',
                '<script src="./scratch-editor.js"></script>');
        fs.writeFileSync(path.join(outDir, 'index.html'), demo);
    }
});

/**
 * Dev server only: serve the demo at / and the GUI runtime assets from
 * the package, mirroring the built dist/web layout.
 * @returns {object} Vite plugin.
 */
const serveGuiAssetsInDev = () => ({
    name: 'serve-scratch-gui-assets-dev',
    apply: 'serve',
    configureServer (server) {
        server.middlewares.use((req, res, next) => {
            const url = decodeURIComponent((req.url || '/').split('?')[0]);
            if (url === '/') {
                req.url = '/demo.html';
                next();
                return;
            }
            const prefixes = ['/static/', '/chunks/'];
            const isWorker = url === '/extension-worker.js';
            if (isWorker || prefixes.some(prefix => url.startsWith(prefix))) {
                const filePath = path.join(guiDist, url);
                if (filePath.startsWith(guiDist) && fs.existsSync(filePath) &&
                    fs.statSync(filePath).isFile()) {
                    // Worker scripts are rejected without a JavaScript
                    // MIME type, so set it (and friends) explicitly.
                    const mimeTypes = {
                        '.js': 'text/javascript',
                        '.json': 'application/json',
                        '.svg': 'image/svg+xml',
                        '.png': 'image/png',
                        '.jpg': 'image/jpeg',
                        '.wav': 'audio/wav',
                        '.css': 'text/css'
                    };
                    const contentType = mimeTypes[path.extname(filePath)];
                    if (contentType) {
                        res.setHeader('Content-Type', contentType);
                    }
                    res.end(fs.readFileSync(filePath));
                    return;
                }
            }
            next();
        });
    }
});

/**
 * Web (embedded) build: the same GUI as the Electron renderer, packaged
 * with Vite as a plain browser bundle that defines the <scratch-editor>
 * custom element. Electron keeps its webpack build (webpack.main.js /
 * webpack.renderer.js); only this web build moved to Vite.
 */
export default defineConfig(({mode}) => ({
    root: path.resolve(rootDir, 'src/web'),
    // Relative asset URLs, like webpack's publicPath 'auto': the bundle
    // works from any hosting path as long as dist/web stays together.
    base: './',
    plugins: [
        // No react-intl Babel plugin: it only extracted message
        // descriptors for translation tooling, and the GUI ships
        // prebuilt with its translations. French UI is verified in the
        // headless browser test of the built demo.
        react(),
        cssInjectedByJs(),
        copyGuiAssets(),
        serveGuiAssetsInDev()
    ],
    define: {
        '__static': JSON.stringify('static'),
        'process.env.NODE_ENV': JSON.stringify(mode),
        'global': 'globalThis'
    },
    css: {
        modules: {
            localsConvention: 'camelCase',
            generateScopedName: '[name]_[local]_[hash:base64:5]'
        },
        postcss: {
            plugins: [
                require('postcss-import'),
                require('postcss-simple-vars'),
                require('autoprefixer')
            ]
        }
    },
    assetsInclude: ['**/*.hex'],
    optimizeDeps: {
        include: [
            '@scratch/scratch-gui',
            'react',
            'react-dom',
            'react-dom/client',
            'redux',
            'react-redux',
            'jszip',
            'lodash.bindall',
            'lodash.omit',
            'prop-types'
        ]
    },
    server: {
        port: 8601
    },
    build: {
        outDir,
        emptyOutDir: true,
        sourcemap: true,
        // Same browser floor as the old webpack/Babel web targets.
        target: ['chrome109', 'edge109', 'firefox115', 'safari16'],
        // .hex firmware assets inline as data URLs up to 16 KiB, like
        // the old url-loader rule.
        assetsInlineLimit: 16 * 1024,
        lib: {
            entry: path.resolve(rootDir, 'src/web/index.js'),
            name: 'ScratchEditor',
            formats: ['iife'],
            fileName: () => 'scratch-editor.js'
        },
        rollupOptions: {
            output: {
                assetFileNames: 'static/assets/[name]-[hash][extname]',
                chunkFileNames: 'chunks/[name]-[hash].js'
            }
        }
    }
}));
