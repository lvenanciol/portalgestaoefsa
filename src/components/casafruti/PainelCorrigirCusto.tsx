/**
 * PAINEL "CORRIGIR CUSTO" — TAREFA CFAT b, 25/12/2026
 * ===================================================
 * O DONO:
 *   "Criar botao 'Corrigir custo' a direita do botao 'colunas' que, ao
 *    clique, deve exibir tabela com cod. Produto, descricao do produto, nome
 *    da empresa sem custo, data da ultima venda, custo med. atual, custo cd,
 *    custo frequente, custo corrigido (dropdown com 'custo cd: valor' e
 *    'custo frequente: valor')."
 *
 * Depois: "no painel 'Todos sem custo' e também no resultado exibido ao
 * marcar o filtro 'Mostrar só produtos sem custo'".
 *
 * POR QUE VIROU COMPONENTE PRÓPRIO
 * --------------------------------
 * Nasceu dentro de `PainelTodosSemCusto.tsx`. Como o dono pediu as duas
 * telas, o mesmo painel precisa aparecer também na grade do N3
 * (`DetalheGruposNovo`). Duplicar 300 linhas de tabela em dois arquivos
 * garantiria que as duas versões divergissem no primeiro ajuste — então o
 * componente mora aqui e as duas telas o importam.
 *
 * A GRAVAÇÃO É LOCAL (opção C, acordada com o dono)
 * -------------------------------------------------
 * A escrita no Sankhya está bloqueada por medição, não por suposição:
 *   1) `DbExplorerSP.executeQuery` recusa DML com CORE_E03690 — "Permitido
 *      apenas a execução de consultas";
 *   2) a edge do proxy fixa o `serviceName`, então não dá para chamar o
 *      serviço de escrita do ERP.
 * Até lá: o valor corrigido vive em `casafruti_custo_override` e o PGE o lê
 * com prioridade sobre `casafruti_custo`. Efeito imediato em todas as telas,
 * zero risco ao ERP, tudo reversível e com autor.
 */
import { useEffect, useState } from 'react'
import { AlertTriangle, Loader2, Wrench, X } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useNomesLojas } from '@/hooks/useNomesLojas'

/**
 * NOMES DAS EMPRESAS — exportado porque a grade do N3 precisa traduzir o
 * texto de `lojas_sem_custo` de volta para CÓDIGO ao montar o painel de
 * correção. É a mesma tabela da rota `casafruti_sem_custo_todos.js` e do
 * `PainelTodosSemCusto`; se uma mudar, as três têm de acompanhar.
 */
export const NOMES_EMPRESA: Record<number, string> = {
  1: 'MARIZ E BARROS',
  2: 'ADM RJ',
  3: 'BARRA DA TIJUCA',
  4: 'SIQUEIRA CAMPOS',
  5: 'ADM ES',
  6: 'ITAPARICA',
  7: 'RECREIO',
  8: 'RIO 2',
  9: 'CAMPOS',
  10: 'ARARUAMA',
  11: 'CD RJ',
  12: 'ICARAI',
  13: 'FREGUESIA',
  14: 'BONFIM',
  15: 'TIJUCA',
}

interface CorrigirItem {
  codprod: number
  produto: string
  empresa: number
  empresa_nome: string
  data_ultima_venda: string | null
  custo_atual: number
  custo_cd: number | null
  custo_frequente: number | null
  override: { custo: number; status: string; origem: string } | null
}

function brl(v: any): string {
  const x = Number(v)
  if (v === null || v === undefined || isNaN(x)) return '—'
  return (
    'R$ ' +
    x
      .toFixed(2)
      .replace('.', ',')
      .replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  )
}

export function PainelCorrigirCusto({
  ano,
  mes,
  empresas,
  meses,
  onFechar,
}: {
  ano: number
  mes: number
  /**
   * Empresas cujas linhas sem custo devem aparecer.
   * O painel "Todos sem custo" passa UMA (a loja aberta). A grade do N3 passa
   * as lojas do filtro — a rota aceita lista desde 25/12/2026.
   */
  empresas: number[]
  meses: number
  onFechar: () => void
}) {
  /**
   * NOME DA LOJA — ABREVIADO de Cadastro de Lojas (25/12/2026).
   * A coluna "EMPRESA SEM CUSTO" mostra o mesmo nome da tela de cadastro.
   */
  const { nomeLoja } = useNomesLojas()
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [msg, setMsg] = useState('')
  const [itens, setItens] = useState<CorrigirItem[]>([])
  const [escolhas, setEscolhas] = useState<Record<string, string>>({})
  const [salvando, setSalvando] = useState<string | null>(null)
  /**
   * "GRAVAR TODOS" — item (a1) do dono, 25/12/2026:
   * "Criar botão 'gravar todos' no cabeçalho/coluna que exibe gravar por item,
   *  para gravar todos os custos corrigidos item/loja".
   *
   * Grava em SEQUÊNCIA (não em paralelo): cada POST é um registro em
   * `casafruti_custo_override`. Em paralelo, 300 requisições de uma vez
   * saturam o PocketBase — foi o que já derrubou a tela em 05/12.
   */
  const [gravandoTodos, setGravandoTodos] = useState(false)
  const [progresso, setProgresso] = useState<{ feito: number; total: number } | null>(null)

  const chave = empresas.join(',')

  const carregar = async () => {
    if (!empresas.length) {
      setItens([])
      setCarregando(false)
      return
    }
    setCarregando(true)
    setErro('')
    try {
      const r = await pb.send(
        `/backend/v1/casafruti/corrigir-custo?ano=${ano}&mes=${mes}&empresa=${chave}&meses=${meses}`,
        { method: 'GET' },
      )
      const lista: CorrigirItem[] = r.itens || []
      setItens(lista)
      /**
       * PRÉ-SELEÇÃO — o custo CD quando existe, senão o frequente. É o
       * caminho mais curto para o caso comum (a loja não tem, o CD tem).
       * `manual` fica para quem não tem nenhum dos dois.
       *
       * A chave inclui a EMPRESA: na grade do N3 o mesmo produto pode estar
       * sem custo em duas lojas, e as duas linhas precisam de valores
       * independentes.
       */
      const e: Record<string, string> = {}
      for (const it of lista) {
        const k = String(it.codprod) + '|' + String(it.empresa)
        if (it.override) {
          e[k] = String(it.override.custo)
        } else if (it.custo_cd !== null && it.custo_cd !== undefined && it.custo_cd > 0) {
          e[k] = String(it.custo_cd)
        } else if (
          it.custo_frequente !== null &&
          it.custo_frequente !== undefined &&
          it.custo_frequente > 0
        ) {
          e[k] = String(it.custo_frequente)
        } else {
          e[k] = ''
        }
      }
      setEscolhas(e)
    } catch (err: any) {
      setErro(String((err && (err.message || err.error)) || err).slice(0, 220))
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    void carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ano, mes, chave, meses])

  const salvar = async (it: CorrigirItem) => {
    const k = String(it.codprod) + '|' + String(it.empresa)
    const valor = Number(String(escolhas[k] || '').replace(',', '.'))
    if (!(valor > 0)) {
      setMsg('Informe um custo maior que zero para o produto ' + it.codprod + '.')
      return
    }
    setSalvando(k)
    setMsg('')
    try {
      await pb.send('/backend/v1/casafruti/corrigir-custo', {
        method: 'POST',
        body: {
          codemp: it.empresa,
          codprod: it.codprod,
          produto: it.produto,
          data_ref: it.data_ultima_venda || new Date().toISOString().slice(0, 10),
          custo_novo: valor,
          origem: 'manual',
        },
      })
      setMsg(`Custo de ${it.produto} gravado no PGE. Sincronização com o Sankhya pendente.`)
      await carregar()
    } catch (err: any) {
      setMsg('Falha ao gravar: ' + String((err && (err.message || err.error)) || err).slice(0, 160))
    } finally {
      setSalvando(null)
    }
  }

  /**
   * GRAVA TODAS as linhas que têm valor — item (a1).
   * Regra: só entra quem tem valor > 0 (as linhas vazias são puladas, não
   * viram erro) e quem já foi corrigido é REGRAVADO, porque o dono pode ter
   * mudado o valor. Ao fim, recarrega a lista para refletir o que foi gravado.
   */
  const gravarTodos = async () => {
    const alvos: { it: CorrigirItem; valor: number }[] = []
    for (const it of itens) {
      const k = String(it.codprod) + '|' + String(it.empresa)
      const v = Number(String(escolhas[k] || '').replace(',', '.'))
      if (v > 0) alvos.push({ it: it, valor: v })
    }
    if (!alvos.length) {
      setMsg('Nenhuma linha tem custo preenchido para gravar.')
      return
    }
    setGravandoTodos(true)
    setMsg('')
    setProgresso({ feito: 0, total: alvos.length })
    let ok = 0
    let falhou = 0
    for (let i = 0; i < alvos.length; i++) {
      const { it, valor } = alvos[i]
      try {
        await pb.send('/backend/v1/casafruti/corrigir-custo', {
          method: 'POST',
          body: {
            codemp: it.empresa,
            codprod: it.codprod,
            produto: it.produto,
            data_ref: it.data_ultima_venda || new Date().toISOString().slice(0, 10),
            custo_novo: valor,
            origem: 'manual',
          },
        })
        ok++
      } catch (_) {
        falhou++
      }
      setProgresso({ feito: i + 1, total: alvos.length })
    }
    setGravandoTodos(false)
    setMsg(
      'Gravação concluída: ' +
        ok +
        ' produto(s) gravado(s)' +
        (falhou ? ' · ' + falhou + ' falha(s)' : '') +
        '. Sincronização com o Sankhya pendente.',
    )
    await carregar()
    setProgresso(null)
  }

  return (
    <div className="mx-4 my-2 rounded border" style={{ borderColor: '#E5E7EB' }}>
      <div
        className="flex items-center gap-2 px-3 py-2 border-b"
        style={{ borderColor: '#E5E7EB', background: '#FFFBEB' }}
      >
        <Wrench className="h-3.5 w-3.5" style={{ color: '#B45309' }} />
        <span className="text-[12px] font-semibold text-gray-800">Corrigir custo</span>
        <span className="text-[11px] text-gray-500">{itens.length} produto(s) sem custo</span>
        {/**
         * BOTÃO "GRAVAR TODOS" — item (a1) do dono, 25/12/2026.
         * Fica no cabeçalho do painel, à esquerda do X, e não na coluna:
         * a coluna já tem o "Gravar" por linha, e o dono pediu o geral no
         * cabeçalho. Fica desabilitado quando não há nenhuma linha com valor.
         */}
        <button
          type="button"
          onClick={() => void gravarTodos()}
          disabled={gravandoTodos || carregando || itens.length === 0}
          className="ml-auto mr-2 inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
          style={{ background: '#047857' }}
          title="Gravar todos os custos corrigidos desta lista"
        >
          {gravandoTodos ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin" />
              Gravando {progresso ? progresso.feito + '/' + progresso.total : '…'}
            </>
          ) : (
            'Gravar todos'
          )}
        </button>
        <button
          type="button"
          onClick={onFechar}
          className="text-gray-400 hover:text-gray-700"
          aria-label="Fechar painel de correção"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {erro && <div className="px-3 py-2 text-[11px] text-red-700 bg-red-50">{erro}</div>}
      {msg && <div className="px-3 py-2 text-[11px] text-emerald-800 bg-emerald-50">{msg}</div>}

      {carregando ? (
        <div className="px-3 py-6 text-center text-[11.5px] text-gray-500">
          Buscando os custos de CD e das demais empresas…
        </div>
      ) : itens.length === 0 ? (
        <div className="px-3 py-6 text-center text-[11.5px] text-gray-500 flex items-center justify-center gap-2">
          <AlertTriangle className="h-3.5 w-3.5" />
          Nenhum produto sem custo nesta seleção.
        </div>
      ) : (
        <div className="max-h-[320px] overflow-auto">
          <table className="w-full text-[11.5px]">
            <thead className="sticky top-0 bg-white">
              <tr
                className="text-gray-500 text-[10.5px] text-left"
                style={{ borderBottom: '1px solid #E5E7EB' }}
              >
                <th className="px-3 py-1.5 font-medium">Cód. Produto</th>
                <th className="px-3 py-1.5 font-medium">Descrição do produto</th>
                <th className="px-3 py-1.5 font-medium">Empresa sem custo</th>
                <th className="px-3 py-1.5 font-medium">Data da última venda</th>
                <th className="px-3 py-1.5 font-medium text-right">Custo méd. atual</th>
                <th className="px-3 py-1.5 font-medium text-right">Custo CD</th>
                <th className="px-3 py-1.5 font-medium text-right">Custo frequente</th>
                <th className="px-3 py-1.5 font-medium">Custo corrigido</th>
                <th className="px-3 py-1.5 font-medium">
                  {/**
                   * O DONO pediu o "gravar todos" "no cabeçalho/coluna que
                   * exibe gravar por item" — os dois caminhos apontam para o
                   * mesmo lugar. Este botão no TH cobre a leitura "na coluna";
                   * o do cabeçalho do painel cobre a leitura "no cabeçalho".
                   * Ambos chamam `gravarTodos`, então não há divergência.
                   */}
                  <button
                    type="button"
                    onClick={() => void gravarTodos()}
                    disabled={gravandoTodos || carregando || itens.length === 0}
                    className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-white disabled:opacity-50"
                    style={{ background: '#047857' }}
                    title="Gravar todos"
                  >
                    {gravandoTodos ? '…' : 'Gravar todos'}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {itens.map((it) => {
                const k = String(it.codprod) + '|' + String(it.empresa)
                const semOpcao =
                  (it.custo_cd === null || it.custo_cd === undefined || it.custo_cd <= 0) &&
                  (it.custo_frequente === null ||
                    it.custo_frequente === undefined ||
                    it.custo_frequente <= 0)
                return (
                  <tr key={k} style={{ borderBottom: '1px solid #F3F4F6' }}>
                    <td className="px-3 py-1.5 tabular-nums text-gray-700">{it.codprod}</td>
                    <td className="px-3 py-1.5 text-gray-800">{it.produto}</td>
                    <td className="px-3 py-1.5 text-gray-600">
                      {nomeLoja(it.empresa, NOMES_EMPRESA)}
                    </td>
                    <td className="px-3 py-1.5 tabular-nums text-gray-600">
                      {it.data_ultima_venda
                        ? it.data_ultima_venda.split('-').reverse().join('/')
                        : '—'}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{brl(it.custo_atual)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      {it.custo_cd === null || it.custo_cd === undefined ? '—' : brl(it.custo_cd)}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      {it.custo_frequente === null || it.custo_frequente === undefined
                        ? '—'
                        : brl(it.custo_frequente)}
                    </td>
                    <td className="px-3 py-1.5">
                      {/**
                       * DROPDOWN com as duas opções + campo manual.
                       * O `select` preenche; o input aceita qualquer valor. Os
                       * dois escrevem no MESMO estado, então não divergem.
                       */}
                      <div className="flex items-center gap-1">
                        <select
                          value={
                            it.custo_cd !== null &&
                            it.custo_cd !== undefined &&
                            Number(escolhas[k]) === Number(it.custo_cd)
                              ? 'cd'
                              : it.custo_frequente !== null &&
                                  it.custo_frequente !== undefined &&
                                  Number(escolhas[k]) === Number(it.custo_frequente)
                                ? 'freq'
                                : 'manual'
                          }
                          onChange={(ev) => {
                            const v = ev.target.value
                            if (v === 'cd' && it.custo_cd) {
                              setEscolhas((p) => ({ ...p, [k]: String(it.custo_cd) }))
                            } else if (v === 'freq' && it.custo_frequente) {
                              setEscolhas((p) => ({ ...p, [k]: String(it.custo_frequente) }))
                            }
                          }}
                          className="h-6 rounded border px-1 text-[11px]"
                          style={{ borderColor: '#E5E7EB' }}
                          aria-label={`Origem do custo do produto ${it.codprod}`}
                        >
                          <option value="cd">
                            {it.custo_cd !== null && it.custo_cd !== undefined
                              ? `custo cd: ${brl(it.custo_cd)}`
                              : 'custo cd: —'}
                          </option>
                          <option value="freq">
                            {it.custo_frequente !== null && it.custo_frequente !== undefined
                              ? `custo frequente: ${brl(it.custo_frequente)}`
                              : 'custo frequente: —'}
                          </option>
                          <option value="manual">manual</option>
                        </select>
                        <input
                          value={escolhas[k] ?? ''}
                          onChange={(ev) => setEscolhas((p) => ({ ...p, [k]: ev.target.value }))}
                          placeholder="0,00"
                          inputMode="decimal"
                          className="h-6 w-20 rounded border px-1 text-[11px] text-right tabular-nums"
                          style={{ borderColor: '#E5E7EB' }}
                          aria-label={`Custo corrigido do produto ${it.codprod}`}
                        />
                      </div>
                      {semOpcao && (
                        <div className="mt-0.5 text-[10px] text-amber-700">
                          sem custo CD nem frequente — digite manualmente
                        </div>
                      )}
                      {it.override && (
                        <div className="mt-0.5 text-[10px] text-emerald-700">
                          já corrigido: {brl(it.override.custo)} ({it.override.status})
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-1.5">
                      <button
                        type="button"
                        disabled={salvando === k}
                        onClick={() => void salvar(it)}
                        className="rounded px-2 py-0.5 text-[11px] font-medium text-white disabled:opacity-50"
                        style={{ background: '#047857' }}
                      >
                        {salvando === k ? '…' : 'Gravar'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <div
        className="px-3 py-1.5 text-[10.5px] text-gray-500 border-t"
        style={{ borderColor: '#E5E7EB' }}
      >
        O custo gravado vale imediatamente em todas as telas do PGE. A gravação no Sankhya
        (TGFCUS.CUSSEMICM / CUSREP) fica pendente até a sincronização.
      </div>
    </div>
  )
}
