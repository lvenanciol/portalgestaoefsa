// DIAGNÓSTICO TEMPORÁRIO — imprime os erros de tipo com linha/coluna.
// Sai com código 1 de propósito para que a saída apareça no log do build.
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const TSC = join(process.cwd(), 'node_modules', '.bin', 'tsc')
let saida = ''
try {
  saida = execFileSync(TSC, ['-p', 'tsconfig.app.json', '--noEmit', '--pretty', 'false'], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=4096' },
    timeout: 300000,
    maxBuffer: 64 * 1024 * 1024,
  })
  console.log('>>> SEM ERROS DE TIPO')
} catch (e) {
  saida = String(e.stdout || '') + String(e.stderr || '')
}
const linhas = saida.split('\n').filter((l) => l.includes('error TS'))
console.log('>>> ERROS DE TIPO: ' + linhas.length)
for (const l of linhas) console.log('>>> ' + l)
process.exit(1)
