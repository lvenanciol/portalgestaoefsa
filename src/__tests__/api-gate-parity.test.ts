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
 * 3. As 5 copias do mapa sao IDENTICAS em conteudo.
 * 4. As 5 funcoes `telaModulo` resolvem os MESMOS modulos — comparadas por
 *    COMPORTAMENTO (o que cada modulo resolve), nao por texto, porque avaliar
 *    o texto prenderia o teste ao estilo de escrita.
 * 5. As tres colecoes de atas/documentos tem donos independentes.
 *
 * NAO e um teste de autorizacao: ele nao prova que a regra de negocio esta
 * correta, so que as cinco copias concordam entre si e que a independencia
 * pedida pelo dono se mantem.
 */

type Mapa = Record<string, string[]>

const MODULOS_CONHECIDOS = [
  'dashboard-executivo',
  'financeiro-contabil',
  'desempenho-unidade',
  'documentos-importacoes',
  'tarefas-agenda',
  'atas-reunioes',
  'ia-gemini',
  'arvore-menus',
  'controle-acessos',
  'plano-estrategico',
  'dashboard',
  'financeiro',
  'financeiro_real',
  'desempenho',
  'indicadores',
  'documentos',
  'tarefas',
  'projetos',
  'atas',
  'emails',
  'contratos',
  'power-bi',
  'ia',
  'menus',
  'acessos',
  'cotacoes',
  'modulo-inexistente',
]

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

/** Extrai o texto de cada `function telaModulo(modulo) { ... }`. */
function extrairTelaModuloTexto(fonte: string): string[] {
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
    return linhas.slice(inicio, fim + 1).join('\n')
  })
}

/**
 * Resolve, para uma funcao telaModulo escrita em texto, quais modulos ela
 * mapeia. Le as linhas no formato dos dois estilos usados no arquivo:
 *
 *   ['documentos-importacoes', 'documentos'],        (dentro de um new Map)
 *   if (modulo === 'documentos-importacoes') return 'documentos'
 *
 * O segundo argumento de cada par e a tela resolvida.
 */
function modulosQueResolve(texto: string): Record<string, string> {
  const resolvidos: Record<string, string> = {}

  // estilo: if (modulo === 'x') return 'y'
  const reIf = /if \(modulo === '([^']+)'\) return '([^']+)'/g
  let m: RegExpExecArray | null
  while ((m = reIf.exec(texto)) !== null) {
    resolvidos[m[1]] = m[2]
  }

  // estilo: ['x', 'y'] dentro do Map de MODULO_TELA
  const rePar = /\['([^']+)',\s*'([^']+)'\]/g
  while ((m = rePar.exec(texto)) !== null) {
    // so conta se ainda nao foi resolvido pelo estilo if
    if (!(m[1] in resolvidos)) resolvidos[m[1]] = m[2]
  }

  return resolvidos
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

  it('as 5 funcoes telaModulo resolvem os mesmos modulos (comparacao por comportamento)', () => {
    const funcoes = extrairTelaModuloTexto(fonte)
    expect(funcoes).toHaveLength(5)

    const resolucoes = funcoes.map((f) => modulosQueResolve(f))

    // a primeira deve resolver os 10 modulos que NAO sao linha da matriz
    expect(Object.keys(resolucoes[0]).length).toBeGreaterThanOrEqual(10)

    for (let i = 1; i < resolucoes.length; i++) {
      expect(
        resolucoes[i],
        'a telaModulo da copia ' +
          (i + 1) +
          ' resolve modulos diferentes da primeira — copia incompleta causa 403 em massa',
      ).toEqual(resolucoes[0])
    }
  })

  it('telaModulo resolve todos os modulos que o mapa cita', () => {
    // nenhum modulo dono pode ficar sem tela: sem tela, a checagem devolve
    // false e a API responde 403 mesmo com a permissao liberada na matriz.
    //
    // Um modulo pode ser resolvido de DUAS formas, e as duas contam:
    //   (a) por um par explicito em MODULO_TELA (ex.: atas-reunioes -> atas)
    //   (b) por ser ele mesmo uma linha da matriz (ex.: projetos -> projetos),
    //       via fallback `if (MODULOS_COM_MATRIZ.has(modulo)) return modulo`
    // Ignorar (b) daria falso positivo em contratos, cotacoes, emails,
    // indicadores, projetos e desempenho — todos resolvidos pelo fallback.
    const texto = extrairTelaModuloTexto(fonte)[0]
    const resolvidos = modulosQueResolve(texto)

    const blocoMatriz = /const MODULOS_COM_MATRIZ = new Map\(\[([\s\S]*?)\]\)/.exec(texto)
    const chavesMatriz = new Set<string>()
    if (blocoMatriz) {
      const reChave = /\['([^']+)',/g
      let mm: RegExpExecArray | null
      while ((mm = reChave.exec(blocoMatriz[1])) !== null) chavesMatriz.add(mm[1])
    }

    const resolve = (m: string) => m in resolvidos || chavesMatriz.has(m)

    const citados = new Set<string>()
    for (const colecao of Object.keys(blocos[0])) {
      for (const modulo of blocos[0][colecao]) citados.add(modulo)
    }

    const semTela = [...citados].filter((m) => !resolve(m))
    expect(
      semTela,
      'modulos citados no mapa que telaModulo nao resolve (nem por MODULO_TELA nem pelo fallback): ' +
        semTela.join(', '),
    ).toEqual([])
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
  })

  it('as 5 copias implementam o gate da ABA (aba_atas revoga a colecao atas)', () => {
    // 23/12/2026: a matriz ja tinha o checkbox "Aba Atas" em Documentos e ja
    // gravava `aba_atas:off`, mas NINGUEM lia. Agora as 5 copias do api_gate
    // precisam honrar a marcacao; se uma so esquecer, a aba some da tela e a
    // API continua entregando o dado — pior que nao ter o gate.
    const ocorrencias = (fonte.match(/aba_atas:off/g) || []).length
    expect(
      ocorrencias,
      'esperava o gate da aba nas 5 copias do api_gate, achei ' + ocorrencias,
    ).toBeGreaterThanOrEqual(5)
  })

  it('nenhuma colecao mistura os modulos das atas com outro dono', () => {
    // o defeito antigo: atas e atas_reunioes listavam um ao outro.
    for (const colecao of Object.keys(blocos[0])) {
      const donos = blocos[0][colecao]
      const temAtas = donos.includes('atas-reunioes')
      if (!temAtas) continue
      // as unicas colecoes que legitimamente pertencem ao modulo atas-reunioes
      expect(
        ['atas_reunioes', 'parceiros'],
        'colecao ' + colecao + ' nao deveria pertencer a atas-reunioes',
      ).toContain(colecao)
    }
  })
})
