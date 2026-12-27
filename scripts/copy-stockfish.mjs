import { copyFileSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const binDir = join(process.cwd(), 'node_modules', 'stockfish', 'bin')
const outputDir = join(process.cwd(), 'public', 'stockfish')
mkdirSync(outputDir, { recursive: true })

const jsFile = readdirSync(binDir).find((file) => /^stockfish-.*-lite-single\.js$/.test(file))
const wasmFile = readdirSync(binDir).find((file) => /^stockfish-.*-lite-single\.wasm$/.test(file))

if (!jsFile || !wasmFile) {
  throw new Error('Stockfish lite single-threaded JS/WASM assets were not found')
}

copyFileSync(join(binDir, jsFile), join(outputDir, jsFile))
copyFileSync(join(binDir, wasmFile), join(outputDir, wasmFile))
