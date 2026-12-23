// ============================================================================
// TYPECHECK COM BASELINE — PGE (25/11/2026)
//
// PROBLEMA QUE ISTO RESOLVE
// O pipeline do projeto rodava apenas: oxlint (lint) + oxfmt (formato) +
// `vite build`. O `vite build` usa esbuild, que REMOVE OS TIPOS SEM VERIFICAR.
// Resultado: um `error TS2304: Cannot find name 'pricing'` (12/11) e um
// `TS2304: peso is not defined` (25/11) passaram com QA 5/5 verde e só
// apareceram na tela, para o dono.
//
// POR QUE BASELINE E NÃO `tsc` PURO
// O projeto tem `strict: false` e nunca teve typecheck no build, então já
// existem erros pré-existentes. Ligar `tsc` puro quebraria o build de hoje e
// travaria toda entrega até alguém limpar centenas de erros antigos.
// A regra adotada: o build FALHA em erro NOVO; os antigos ficam registrados
// no baseline e devem ser reduzidos aos poucos.
//
// COMO OPERAR
//   - Erro novo apareceu?       o build falha e lista os erros novos.
//   - Corrigiu erros antigos?   rode `npm run typecheck:baseline` para
//                               regravar a lista (ela só encolhe).
//   - Baseline sumiu/é o 1º run? ele é criado automaticamente e o build passa.
//
// DETALHES DE AMBIENTE (custaram rodadas no passado)
//   - NUNCA chamar via `npx`: o npx pendura dentro do prebuild.
//     Usamos o binário em node_modules/.bin direto.
//   - `tsc` em ~480 arquivos pode estourar a memória do sandbox:
//     subimos o heap para 4096 MB.
//   - O exit code do filho é lido explicitamente; não confiamos só no throw.
//
// MEDIÇÃO (22/12/2026): o build passa setup → typecheck → build. Para saber
// quanto o typecheck custa, compare o tempo de apply_changes antes/depois.
// ============================================================================
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

const RAIZ = process.cwd()
const BASELINE = join(RAIZ, 'scripts', 'typecheck-baseline.json')
const TSC = join(RAIZ, 'node_modules', '.bin', 'tsc')
const GERAR_BASELINE = process.argv.includes('--gravar-baseline')

function rodarTsc() {
  // --noEmit: não gera arquivos; -p: usa o projeto do app (src + tailwind).
  //
  // INCREMENTAL (22/12/2026 — lentidão do bot): o tsc recompilava os 276
  // arquivos de src/ do zero em TODO build, e o baseline está zerado (nenhum
  // erro a reportar). Com --incremental + tsBuildInfoFile dentro de
  // node_modules/.cache, o tsc relê só o que mudou desde o build anterior.
  // O cache mora em node_modules (já no .gitignore), então não suja o repo.
  // Se o cache não existir (primeiro build, pod recriado), cai no caminho
  // antigo: checagem completa, mesmo resultado.
  const args = [
    '-p',
    'tsconfig.app.json',
    '--noEmit',
    '--pretty',
    'false',
    '--incremental',
    '--tsBuildInfoFile',
    'node_modules/.cache/tsbuildinfo-typecheck.json',
  ]
  try {
    const saida = execFileSync(TSC, args, {
      cwd: RAIZ,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=4096' },
      timeout: 300000,
      maxBuffer: 64 * 1024 * 1024,
    })
    return { codigo: 0, saida: saida || '' }
  } catch (e) {
    // tsc devolve exit != 0 quando há erros: a saída útil está em stdout/stderr
    const stdout = typeof e.stdout === 'string' ? e.stdout : String(e.stdout || '')
    const stderr = typeof e.stderr === 'string' ? e.stderr : String(e.stderr || '')
    return {
      codigo: e.status === null || e.status === undefined ? -1 : e.status,
      saida: stdout + stderr,
    }
  }
}

// Formato: "src/pages/X.tsx(12,5): error TS2304: Cannot find name 'x'."
// A chave usa arquivo + código + mensagem normalizada (sem linha/coluna),
// para que mover código de linha não faça o baseline envelhecer.
function extrairErros(saida) {
  const re = /^(.+?)\((\d+),(\d+)\):\s+error\s+(TS\d+):\s+(.*)$/gm
  const vistos = new Set()
  let m
  while ((m = re.exec(saida)) !== null) {
    const arquivo = m[1].replace(/\\/g, '/').trim()
    const codigo = m[4]
    const mensagem = m[5].trim().replace(/\s+/g, ' ')
    vistos.add(`${arquivo} :: ${codigo} :: ${mensagem}`)
  }
  return [...vistos].sort()
}

function log(txt) {
  process.stdout.write(txt + '\n')
}

const tInicio = Date.now()
const { codigo, saida } = rodarTsc()
const tFim = Date.now()

/**
 * REGISTRO DA DURAÇÃO — FASE 1, 23/12/2026.
 * ==========================================
 * PROBLEMA: a instrumentação acima imprimia a duração no STDOUT do build, e
 * o stdout não chega a quem investiga por MCP — skip_cloud_list_logs cobre
 * só runtime (requests, hooks, e-mails, crons). O número existia e era
 * invisível, então o ganho do --incremental nunca pôde ser medido.
 *
 * AGORA: cada execução grava {ms, em} em node_modules/.cache/typecheck-ultimo.txt.
 * gen-version.mjs roda logo depois no prebuild e lê este arquivo para embutir
 * a duração no comentário de src/lib/app-version.ts — que é versionado e
 * portanto legível por qualquer um, sem depender de log.
 *
 * node_modules/.cache NÃO é versionado (.gitignore), então isto não suja o
 * repositório. Se a escrita falhar, o build segue: medir não pode quebrar.
 */
try {
  const cacheDir = join(RAIZ, 'node_modules', '.cache')
  mkdirSync(cacheDir, { recursive: true })
  writeFileSync(
    join(cacheDir, 'typecheck-ultimo.txt'),
    JSON.stringify({ ms: tFim - tInicio, em: new Date().toISOString() }),
    'utf8',
  )
} catch (_) {
  /* medir não pode quebrar o build */
}

if (codigo === 0) {
  log('[typecheck] OK — nenhum erro de tipo. (' + (tFim - tInicio) + 'ms)')
  // se havia baseline e agora está limpo, remove para não mascarar o futuro
  if (existsSync(BASELINE)) {
    const antigos = JSON.parse(readFileSync(BASELINE, 'utf8'))
    if (Array.isArray(antigos) && antigos.length > 0) {
      writeFileSync(BASELINE, JSON.stringify([], null, 2))
      log('[typecheck] baseline zerado (projeto sem erros de tipo).')
    }
  }
  process.exit(0)
}

const erros = extrairErros(saida)

if (!erros.length) {
  // tsc falhou sem erro de tipo reconhecível: configuração, memória, crash.
  log('[typecheck] FALHA DE EXECUÇÃO do tsc (não é erro de tipo):')
  log(saida.slice(0, 4000))
  process.exit(1)
}

if (GERAR_BASELINE || !existsSync(BASELINE)) {
  mkdirSync(dirname(BASELINE), { recursive: true })
  writeFileSync(BASELINE, JSON.stringify(erros, null, 2))
  log(`[typecheck] baseline gravado com ${erros.length} erro(s) pré-existente(s).`)
  log('[typecheck] a partir de agora o build FALHA se aparecer erro novo.')
  process.exit(0)
}

const conhecidos = new Set(JSON.parse(readFileSync(BASELINE, 'utf8')))
const novos = erros.filter((e) => !conhecidos.has(e))
const corrigidos = [...conhecidos].filter((e) => !erros.includes(e))

if (novos.length) {
  log('[typecheck] BUILD BLOQUEADO — erro(s) de tipo NOVO(S):')
  for (const n of novos) log('  ✗ ' + n)
  if (corrigidos.length)
    log(
      `[typecheck] (${corrigidos.length} erro(s) antigo(s) foram corrigidos — rode "npm run typecheck:baseline")`,
    )
  log('[typecheck] corrija o(s) erro(s) acima antes de buildar.')
  process.exit(1)
}

log(`[typecheck] OK — ${erros.length} erro(s) pré-existente(s), 0 novo(s).`)
if (corrigidos.length) {
  log(
    `[typecheck] ${corrigidos.length} erro(s) antigo(s) sumiram — regrave o baseline com "npm run typecheck:baseline".`,
  )
}
process.exit(0)
