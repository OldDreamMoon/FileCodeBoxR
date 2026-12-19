// Compile the frontend test suite into a single Node-runnable bundle.
import { createRequire } from 'node:module'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const require = createRequire(
  realpathSync(new URL('../node_modules/vite/package.json', import.meta.url))
)
const { build } = require('esbuild')
if (!process.argv[2])
  throw new Error('An output path for the compiled test bundle is required')
await build({
  entryPoints: [fileURLToPath(new URL('../tests/regression.ts', import.meta.url))],
  outfile: process.argv[2],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  // Node's isolation=none runner can finish already registered tests after a
  // later import throws. Require complete evaluation of this bundled entry.
  banner: { js: `process.on('exit', () => { if (!globalThis.__fcbRegressionLoaded) { console.error('Regression bundle did not finish registering its suites'); process.exitCode = 1 } });` },
  footer: { js: 'globalThis.__fcbRegressionLoaded = true;' },
  alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) },
  define: {
    'import.meta.env.MODE': '"test"',
    'import.meta.env.VITE_API_BASE_URL_DEV': '"https://upload.test/box/"',
    'import.meta.env.VITE_API_BASE_URL_PROD': '"https://upload.test/box/"'
  }
})
