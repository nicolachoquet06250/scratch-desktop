const path = require('path');

const CopyWebpackPlugin = require('copy-webpack-plugin');
const HtmlWebpackPlugin = require('html-webpack-plugin');

const makeConfig = require('./webpack.makeConfig.js');

const getModulePath = moduleName => path.dirname(require.resolve(`${moduleName}`));

/**
 * Web (embedded) build: the same GUI as the Electron renderer, packaged
 * as a plain browser bundle that defines the <scratch-editor> custom
 * element. Output goes to dist/web/ and must be hosted as a whole: the
 * bundle loads chunks, extension-worker.js and static/ relative to its
 * own URL (publicPath 'auto').
 */
module.exports = makeConfig(
    {
        target: 'web',
        entry: {
            'scratch-editor': './src/web/index.js'
        },
        context: path.resolve(__dirname),
        output: {
            filename: '[name].js',
            assetModuleFilename: 'static/assets/[name].[hash][ext]',
            chunkFilename: '[name].bundle.js',
            path: path.resolve(__dirname, 'dist/web'),
            publicPath: 'auto'
        },
        module: {
            rules: [
                {
                    test: /\.(html)$/,
                    use: {loader: 'html-loader'}
                }
            ]
        },
        devServer: {
            static: {
                directory: path.resolve(__dirname, 'dist/web')
            },
            port: 8601,
            hot: false,
            liveReload: false
        }
    },
    {
        name: 'web',
        web: true,
        useReact: true,
        babelPaths: [
            path.resolve(__dirname, 'src', 'web'),
            /node_modules[\\/]+@scratch[\\/]+[^\\/]+[\\/]+src/,
            /node_modules[\\/]+pify/,
            /node_modules[\\/]+@vernier[\\/]+godirect/
        ],
        plugins: [
            new HtmlWebpackPlugin({
                filename: 'index.html',
                template: 'src/web/demo.html',
                minify: false
            }),
            new CopyWebpackPlugin({
                patterns: [
                    {
                        from: path.join(getModulePath('@scratch/scratch-gui'), 'static'),
                        to: 'static'
                    },
                    {
                        from: 'extension-worker.{js,js.map}',
                        context: getModulePath('@scratch/scratch-gui'),
                        noErrorOnMissing: true
                    },
                    {
                        from: path.join(getModulePath('@scratch/scratch-gui'), 'libraries'),
                        to: 'static/libraries',
                        flatten: true
                    },
                    {
                        from: path.join(getModulePath('@scratch/scratch-gui'), 'chunks'),
                        to: 'chunks',
                        noErrorOnMissing: true
                    }
                ]
            })
        ]
    }
);
