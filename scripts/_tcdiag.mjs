// Verificador temporário: roda o tsc e imprime os erros com linha/coluna,
// para localizar os TS2365 que o baseline ainda carrega.
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const RAIZ = process.cwd()
const TSC = join(RAIZ, 'node_modules', '.bin', 'tsc')

try {
  const out = execFileSync(TSC, ['-p', 'tsconfig.app.json', '--noEmit', '--pretty', 'false'], {
    cwd: RAIZ,
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=4096' },
    timeout: 300000,
    maxBuffer: 64 * 1024 * 1024,
  })
  console.log('SEM ERROS DE TIPO')
  console.log(out || '')
} catch (e) {
  const s = String(e.stdout || '') + String(e.stderr || '')
  const linhas = s.split('\n').filter((l) => l.includes('error TS'))
  console.log('TOTAL DE ERROS: ' + linhas.length)
  for (const l of linhas) console.log(l)
}
