import { describe, expect, it } from 'vitest'
// @ts-expect-error - import cru via Vite (?raw); sem tipos de Node no escopo do app
import fonteBruta from '../../pocketbase/hooks/api_gate.js?raw'

/**
 * PARIDADE DAS 5 COPIAS DO MAPA DE PERMISSOES — api_gate.js
 * =========================================================
 * FASE 3, 23/12/2026.
 *
 * POR QUE ESTE TESTE EXISTE
 * -------------------------
 * `pocketbase/hooks/api_gate.js` contem o mapa de colecao -> modulos donos que
 * decide quem pode ler e escrever cada colecao pela API. O PocketBase executa
 * cada callback numa VM separada e NAO enxerga constantes declaradas no topo
 * do arquivo (ver o comentario "Hook scoping error" no proprio api_gate.js).
 * Por isso o mapa e duplicado CINCO vezes — uma por callback:
 *
 *     onRecordsListRequest   (leitura)
 *     onRecordViewRequest    (leitura)
 *     onRecordCreateRequest  (escrita)
 *     onRecordUpdateRequest  (escrita)
 *     onRecordDeleteRequest  (escrita)
 *
 * A duplicacao e divida consciente. O risco real nao e a duplicacao: e as
 * copias SE SEPARAREM. Se alguem adicionar uma colecao em quatro blocos e
 * esquecer o quinto, aquela operacao passa a usar a regra errada — e o defeito
 * so aparece quando um grupo perde acesso (ou ganha acesso indevido).
 *
 * O QUE ESTE TESTE TRAVA
 * ----------------------
 * 1. As duas copias de LEITURA (list, view) tem de ser identicas.
 * 2. As tres copias de ESCRITA (create, update, delete) tem de ser identicas.
 * 3. A diferenca entre leitura e escrita e EXATAMENTE a conhecida, registrada
 *    abaixo em DIVERGENCIA_CONHECIDA, e nada alem dela.
 *
 * Assim, qualquer divergencia NOVA falha o build, e a divergencia antiga fica
 * documentada em um lugar so, em vez de escondida no meio de 646 linhas.
 *
 * NAO e um teste de autorizacao: ele nao prova que a regra esta correta, so
 * que as cinco copias concordam entre si.
 *
 * O arquivo e lido como texto pelo import `?raw` do Vite — de proposito: o
 * escopo de tipos do app nao inclui `node:fs`, e o tsconfig.app.json esta no
 * `preventAI` do .skip.config.json (nao editavel pelo agente).
 */

/**
 * DIVERGENCIA CONHECIDA — registrada em 23/12/2026, NAO presumida como correta.
 *
 * Em `atas_reunioes`, o mapa de LEITURA concede acesso a quem tem o modulo
 * `documentos-importacoes`; o mapa de ESCRITA concede a quem tem o modulo
 * `atas`. Consequencias:
 *
 *   - quem tem `documentos-importacoes` LE atas_reunioes, mas nao escreve;
 *   - quem tem `atas` ESCREVE atas_reunioes, mas pode nao conseguir ler.
 *
 * Pode ser intencional (duas telas distintas: "Atas" e "Atas de Reunioes") ou
 * pode ser erro de copia. NAO foi alterado porque mudar permissao exige
 * decisao do dono e teste por grupo. Este teste apenas garante que a diferenca
 * nao cresca sem alguem perceber.
 */
const DIVERGENCIA_CONHECIDA = {
  colecao: 'atas_reunioes',
  leitura: ['atas-reunioes', 'documentos-importacoes'],
  escrita: ['atas-reunioes', 'atas'],
}

type Mapa = Record<string, string[]>

/** Extrai cada bloco `const M = { ... }` do arquivo, na ordem em que aparece. */
function extrairBlocos(fonte: string): Mapa[] {
  const linhas = fonte.split('\n')
  const inicios: number[] = []
  for (let i = 0; i < linhas.length; i++) {
    if (/^\s*const M = \{/.test(linhas[i])) inicios.push(i)
  }

  return inicios.map((inicio) => {
    let profundidade = 0
    let fim = linhas.length - 1
    for (let j = inicio; j < linhas.length; j++) {
      profundidade += (linhas[j].match(/\{/g) || []).length
      profundidade -= (linhas[j].match(/\}/g) || []).length
      if (j > inicio && profundidade === 0) {
        fim = j
        break
      }
    }

    const mapa: Mapa = {}
    for (let j = inicio; j <= fim; j++) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*):\s*\[(.*?)\],?\s*$/.exec(linhas[j])
      if (!m) continue
      const modulos = m[2]
        .split(',')
        .map((x) => x.trim().replace(/^['"]|['"]$/g, ''))
        .filter(Boolean)
      mapa[m[1]] = modulos
    }
    return mapa
  })
}

/** Normaliza um mapa para comparacao estavel (ordem de chaves e de modulos). */
function canonico(mapa: Mapa): string {
  const chaves = Object.keys(mapa).sort()
  return chaves.map((k) => k + '=' + [...mapa[k]].sort().join('|')).join('\n')
}

describe('api_gate.js — paridade das 5 copias do mapa de permissoes', () => {
  const fonte = String(fonteBruta)
  const blocos = extrairBlocos(fonte)

  it('tem exatamente 5 blocos (um por callback)', () => {
    expect(blocos).toHaveLength(5)
  })

  it('todas as copias mapeiam o mesmo conjunto de colecoes', () => {
    expect(blocos.length).toBeGreaterThan(0)
    const conjuntos = blocos.map((b) => Object.keys(b).sort().join(','))
    const referencia = conjuntos[0]
    for (let i = 1; i < conjuntos.length; i++) {
      expect(conjuntos[i], 'bloco ' + (i + 1) + ' tem colecoes diferentes do bloco 1').toBe(
        referencia,
      )
    }
  })

  it('as duas copias de LEITURA sao identicas (list = view)', () => {
    expect(canonico(blocos[1]), 'onRecordViewRequest diverge de onRecordsListRequest').toBe(
      canonico(blocos[0]),
    )
  })

  it('as tres copias de ESCRITA sao identicas (create = update = delete)', () => {
    const escritaCreate = canonico(blocos[2])
    expect(canonico(blocos[3]), 'onRecordUpdateRequest diverge de onRecordCreateRequest').toBe(
      escritaCreate,
    )
    expect(canonico(blocos[4]), 'onRecordDeleteRequest diverge de onRecordCreateRequest').toBe(
      escritaCreate,
    )
  })

  it('a unica diferenca entre LEITURA e ESCRITA e a divergencia conhecida', () => {
    const leitura = blocos[0]
    const escrita = blocos[2]
    const problemas: string[] = []

    for (const colecao of Object.keys(leitura)) {
      const a = [...leitura[colecao]].sort().join('|')
      const b = [...(escrita[colecao] || [])].sort().join('|')
      if (a === b) continue

      if (colecao === DIVERGENCIA_CONHECIDA.colecao) {
        const leituraEsperada = [...DIVERGENCIA_CONHECIDA.leitura].sort().join('|')
        const escritaEsperada = [...DIVERGENCIA_CONHECIDA.escrita].sort().join('|')
        if (a !== leituraEsperada || b !== escritaEsperada) {
          problemas.push(
            colecao +
              ': divergencia mudou de forma nao registrada (leitura=' +
              a +
              ' escrita=' +
              b +
              ')',
          )
        }
        continue
      }

      problemas.push(colecao + ': leitura=' + a + ' escrita=' + b)
    }

    expect(
      problemas,
      'colecoes com leitura diferente da escrita:\n' + problemas.join('\n'),
    ).toEqual([])
  })

  it('a divergencia conhecida continua existindo exatamente como registrada', () => {
    const leitura = blocos[0][DIVERGENCIA_CONHECIDA.colecao]
    const escrita = blocos[2][DIVERGENCIA_CONHECIDA.colecao]

    expect(leitura, 'leitura de ' + DIVERGENCIA_CONHECIDA.colecao + ' mudou').toEqual(
      DIVERGENCIA_CONHECIDA.leitura,
    )
    expect(escrita, 'escrita de ' + DIVERGENCIA_CONHECIDA.colecao + ' mudou').toEqual(
      DIVERGENCIA_CONHECIDA.escrita,
    )
  })
})
