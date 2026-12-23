import { describe, expect, it } from 'vitest'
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
 * copias SE SEPARAREM. Já aconteceu duas vezes neste arquivo:
 *
 *   1. `atas_reunioes` tinha donos diferentes em leitura e escrita, entao
 *      quem tinha `documentos-importacoes` lia mas nao escrevia, e quem tinha
 *      `atas` escrevia mas podia nao ler.
 *   2. a funcao `telaModulo` das copias de view/create/update/delete resolvia
 *      apenas 2 modulos, enquanto a do LIST resolvia 10 — o que fazia a API
 *      responder 403 sempre, para grupo nao-Admin, em documentos-importacoes,
 *      atas-reunioes, tarefas-agenda, desempenho-unidade, ia-gemini,
 *      arvore-menus, controle-acessos e plano-estrategico.
 *
 * O QUE ESTE TESTE TRAVA
 * ----------------------
 * 1. Existem exatamente 5 blocos de mapa.
 * 2. As 5 copias mapeiam o mesmo conjunto de colecoes.
 * 3. As 5 copias sao IDENTICAS em conteudo (leitura e escrita juntas). Apos a
 *    correcao de 23/12/2026 nao ha mais diferenca legitima entre elas.
 * 4. As 5 funcoes `telaModulo` resolvem os mesmos modulos — a divergencia que
 *    causava 403 em massa nao pode voltar.
 * 5. As tres colecoes de atas/documentos tem donos independentes.
 *
 * NAO e um teste de autorizacao: ele nao prova que a regra de negocio esta
 * correta, so que as cinco copias concordam entre si e que a independencia
 * pedida pelo dono se mantem.
 */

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

/** Extrai o corpo de cada `function telaModulo(modulo) { ... }`, sem comentarios. */
function extrairTelaModulo(fonte: string): string[] {
  const linhas = fonte.split('\n')
  const inicios: number[] = []
  for (let i = 0; i < linhas.length; i++) {
    if (/^\s*function telaModulo\(modulo\) \{/.test(linhas[i])) inicios.push(i)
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
    return linhas
      .slice(inicio, fim + 1)
      .filter((l) => !l.trim().startsWith('//'))
      .join('\n')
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

  it('as 5 copias do mapa sao identicas entre si', () => {
    const referencia = canonico(blocos[0])
    for (let i = 1; i < blocos.length; i++) {
      expect(
        canonico(blocos[i]),
        'a copia ' + (i + 1) + ' do mapa diverge da primeira — as copias se separaram',
      ).toBe(referencia)
    }
  })

  it('as 5 funcoes telaModulo resolvem os mesmos modulos', () => {
    const funcoes = extrairTelaModulo(fonte)
    expect(funcoes).toHaveLength(5)

    const referencia = funcoes[0]
    for (let i = 1; i < funcoes.length; i++) {
      expect(
        funcoes[i],
        'a telaModulo da copia ' +
          (i + 1) +
          ' resolve modulos diferentes da primeira — copia incompleta causa 403 em massa',
      ).toBe(referencia)
    }
  })

  it('atas, atas_reunioes e documentos tem donos independentes', () => {
    // diretiva do dono (23/12/2026): as tres permissoes nao se sobrepoem.
    const primeiro = blocos[0]

    expect(primeiro['atas'], 'atas deve pertencer so a documentos-importacoes').toEqual([
      'documentos-importacoes',
    ])
    expect(primeiro['atas_reunioes'], 'atas_reunioes deve pertencer so a atas-reunioes').toEqual([
      'atas-reunioes',
    ])
    // documentos mantem dois donos de proposito: o Financeiro le a mesma colecao.
    expect(primeiro['documentos']).toEqual(['documentos-importacoes', 'financeiro-contabil'])

    // nenhum outro dono pode citar os modulos das atas
    expect(primeiro['atas'].includes('atas-reunioes')).toBe(false)
    expect(primeiro['atas_reunioes'].includes('documentos-importacoes')).toBe(false)
  })
})
