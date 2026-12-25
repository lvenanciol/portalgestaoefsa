/**
 * PAINEL "CORRIGIR CUSTO" — TAREFA CFAT a1/a2/a3 (25/12/2026)
 * ============================================================
 * O DONO, na mesma frase de cada item:
 *
 *  a1) "A tela exibida ao clicar no botão 'corrigir custos' deve ser exibida
 *       no mesmo nível substituindo a tela atual ao invés de deslocar a tela
 *       'itens sem custo' para baixo"
 *       → o painel deixou de ser um bloco `mx-4 my-2` que EMPURRA a grade N2
 *         para baixo. Agora ele SUBSTITUI a grade: enquanto está aberto, a
 *         grade do N2 não é renderizada (o pai decide pelo ramo, ver
 *         `DetalheGruposNovo`/`PainelTodosSemCusto`).
 *
 *  a2) "deve fixar o cabeçalho, ou seja, não deve rolar junto com a rolagem
 *       da grade, o cabeçalho deve ser ordenável ao clique, deve ser
 *       redimensionável e reorganizável por meio de clique e arrasto que
 *       deverão ser memorizados por usuário para reexibição após fechar e
 *       reabrir a tela"
 *       → a tabela escrita à mão virou `GridConfiguravel`, que é o componente
 *         padrão do PGE e já entrega cabeçalho fixo, ordenação por clique,
 *         redimensionamento e reorganização por arrasto, tudo persistido por
 *         usuário (`grade_config_usuario`). Escrever isso à mão de novo seria
 *         duplicar 1.400 linhas de um componente que já existe e é o que as
 *         outras telas usam.
 *
 *  a3) "Remover na caixa amarela o botão 'gravar todos' na tela exibida ao
 *       clicar no botão 'corrigir custos' e manter o botão 'gravar todos'
 *       somente no cabeçalho da grade (print anexo)"
 *       → havia DOIS botões: um na caixa amarela e outro no `<th>` da coluna.
 *         Ficou só o do cabeçalho da grade.
 *
 * O QUE ESTE PAINEL FAZ
 * Lista os produtos sem custo de uma ou mais lojas e permite gravar um custo
 * corrigido por item, em `casafruti_custo_override`. O valor passa a valer em
 * todas as telas do PGE na hora; a gravação no Sankhya (TGFCUS.CUSSEMICM)
 * continua pendente de sincronização — o ERP recusa DML pelo DbExplorerSP.
 */
import { useEffect, useState } from 'react'
import { AlertTriangle, Loader2, X } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { GridConfiguravel, type ColunaGrid } from '@/components/common/GridConfiguravel'
import { BarraProgresso } from '@/components/casafruti/BarraProgresso'
import { useNomesLojas } from '@/hooks/useNomesLojas'

/**
 * RESERVA do nome da loja. O nome exibido vem de `useNomesLojas()` (o
 * abreviado de Cadastro de Lojas); este mapa só cobre o instante em que a rota
 * de nomes ainda não respondeu.
 */
export const NOMES_EMPRESA: Record<number, string> = {
  1: 'MARIZ',
  2: 'ADM JR',
  3: 'BARRA',
  4: 'SIQUEIRA',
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
  /** fecha o painel — o pai volta a exibir a grade que ele substituiu (a1) */
  onFechar: () => void
}) {
  /** abreviado do dono — fonte única de nome de loja no PGE */
  const { nomeLoja } = useNomesLojas()
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [msg, setMsg] = useState('')
  const [itens, setItens] = useState<CorrigirItem[]>([])
  const [escolhas, setEscolhas] = useState<Record<string, string>>({})
  const [salvando, setSalvando] = useState<string | null>(null)
  /**
   * "GRAVAR TODOS" — item (a1) de 25/12, agora ÚNICO (item a3).
   * Grava em SEQUÊNCIA (não em paralelo): cada POST é um registro em
   * `casafruti_custo_override`. Em paralelo, 300 requisições de uma vez
   * saturam o PocketBase — foi o que já derrubou a tela em 05/12.
   */
  /**
   * PROGRESSO REAL DO CARREGAMENTO — TAREFA CFAT a, 25/12/2026.
   * O backend grava a etapa concluída em `sankhya_cache`
   * (`casafruti_cc_prog_<periodo>_<empresas>`) e este efeito lê a cada 700 ms.
   * O % da barra é etapa/total, nunca animação por tempo.
   */
  const [progPct, setProgPct] = useState(0)
  const [progEtapa, setProgEtapa] = useState('iniciando…')
  const [gravandoTodos, setGravandoTodos] = useState(false)
  const [progresso, setProgresso] = useState<{ feito: number; total: number } | null>(null)

  const chave = empresas.join(',')
  const periodo = String(ano) + String(mes).padStart(2, '0')

  /**
   * LEITOR DO PROGRESSO — lê a chave que o backend grava, a cada 700 ms,
   * enquanto o carregamento está em andamento. Best-effort: se a leitura
   * falhar, o carregamento continua e a barra fica na última etapa lida.
   */
  useEffect(() => {
    if (!carregando) return
    let vivo = true
    const chaveProg = 'casafruti_cc_prog_' + periodo + '_' + (chave || '0')
    const ler = async () => {
      try {
        const r = (await pb.send(
          `/api/collections/sankhya_cache/records?filter=${encodeURIComponent(
            `chave='${chaveProg}'`,
          )}&perPage=1`,
          { method: 'GET' },
        )) as any
        const reg = r?.items?.[0]
        if (!vivo || !reg) return
        let p: any = {}
        try {
          p = JSON.parse(reg.payload || '{}')
        } catch (_) {
          /* payload corrompido: segue sem progresso, o carregamento nao para */
        }
        if (typeof p.pct === 'number') {
          /* nunca anda para trás: o backend grava em ordem crescente */
          setProgPct((prev) => Math.max(prev, Math.min(100, p.pct)))
        }
        if (p.etapa) setProgEtapa(String(p.etapa))
      } catch (_) {
        /* leitura de progresso e best-effort */
      }
    }
    void ler()
    const t = setInterval(() => void ler(), 700)
    return () => {
      vivo = false
      clearInterval(t)
    }
  }, [carregando, periodo, chave])

  const carregar = async () => {
    if (!empresas.length) {
      setItens([])
      setCarregando(false)
      return
    }
    setCarregando(true)
    setErro('')
    setProgPct(0)
    setProgEtapa('iniciando…')
    try {
      const r = await pb.send(
        `/backend/v1/casafruti/corrigir-custo?ano=${ano}&mes=${mes}&empresa=${chave}&meses=${meses}&progresso=1`,
        { method: 'GET' },
      )
      const lista: CorrigirItem[] = r.itens || []
      setItens(lista)
      /**
       * PRÉ-SELEÇÃO — o custo CD quando existe, senão o frequente. É o
       * caminho mais curto para o caso comum (a loja não tem, o CD tem).
       */
      const inicial: Record<string, string> = {}
      for (const it of lista) {
        const k = String(it.codprod) + '|' + String(it.empresa)
        if (it.override && it.override.custo) {
          inicial[k] = String(it.override.custo)
        } else if (it.custo_cd !== null && it.custo_cd !== undefined && it.custo_cd > 0) {
          inicial[k] = String(it.custo_cd)
        } else if (
          it.custo_frequente !== null &&
          it.custo_frequente !== undefined &&
          it.custo_frequente > 0
        ) {
          inicial[k] = String(it.custo_frequente)
        }
      }
      setEscolhas(inicial)
    } catch (e: any) {
      setErro(String(e?.message || e).slice(0, 220))
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    void carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ano, mes, chave, meses])

  const num = (v: string): number => {
    const s = String(v || '')
      .replace(/\./g, '')
      .replace(',', '.')
      .trim()
    const n = Number(s)
    return isNaN(n) ? 0 : n
  }

  const salvar = async (it: CorrigirItem) => {
    const k = String(it.codprod) + '|' + String(it.empresa)
    const valor = num(escolhas[k] ?? '')
    if (!(valor > 0)) {
      setErro('Informe um custo maior que zero para gravar o produto ' + it.codprod + '.')
      return
    }
    setSalvando(k)
    setErro('')
    try {
      await pb.send('/backend/v1/casafruti/corrigir-custo', {
        method: 'POST',
        body: {
          empresa: it.empresa,
          codprod: it.codprod,
          produto: it.produto,
          data_ref: it.data_ultima_venda || ano + '-' + String(mes).padStart(2, '0') + '-01',
          custo_novo: valor,
          origem: 'manual',
        },
      })
      setMsg('Custo do produto ' + it.codprod + ' gravado. Sincronização com o Sankhya pendente.')
      await carregar()
    } catch (e: any) {
      setErro(String(e?.message || e).slice(0, 220))
    } finally {
      setSalvando(null)
    }
  }

  /**
   * GRAVAR TODOS — varre as linhas com valor preenchido e grava uma a uma.
   * `alvos` exclui quem está com valor vazio ou zero: gravar zero apagaria a
   * correção e não é o que o botão promete.
   */
  const gravarTodos = async () => {
    const alvos = itens.filter((it) => {
      const k = String(it.codprod) + '|' + String(it.empresa)
      return num(escolhas[k] ?? '') > 0
    })
    if (!alvos.length) {
      setErro('Nenhuma linha tem custo corrigido preenchido para gravar.')
      return
    }
    setGravandoTodos(true)
    setErro('')
    setProgresso({ feito: 0, total: alvos.length })
    let ok = 0
    let falhou = 0
    for (let i = 0; i < alvos.length; i++) {
      const it = alvos[i]
      const k = String(it.codprod) + '|' + String(it.empresa)
      try {
        await pb.send('/backend/v1/casafruti/corrigir-custo', {
          method: 'POST',
          body: {
            empresa: it.empresa,
            codprod: it.codprod,
            produto: it.produto,
            data_ref: it.data_ultima_venda || ano + '-' + String(mes).padStart(2, '0') + '-01',
            custo_novo: num(escolhas[k] ?? ''),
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

  /**
   * COLUNAS DA GRADE — a2.
   * A ordem e os títulos são os do print do dono (25/12): cód. produto,
   * descrição, empresa sem custo, data da última venda, custo méd. atual,
   * custo CD, custo frequente, custo corrigido e a ação gravar.
   *
   * Todas ordenáveis (`valorOrdenacao`) porque ele pediu "ordenável ao
   * clique". A de "Custo corrigido" ordena pelo que está DIGITADO, não pelo
   * valor de origem — é o que a coluna mostra.
   */
  const colunas: ColunaGrid<CorrigirItem>[] = [
    {
      key: 'codprod',
      titulo: 'Cód. Produto',
      largura: 78,
      min: 60,
      render: (it) => <span className="tabular-nums">{it.codprod}</span>,
      valorOrdenacao: (it) => it.codprod,
      valorTexto: (it) => String(it.codprod),
      filtravel: true,
      agrupavel: true,
    },
    {
      key: 'produto',
      titulo: 'Descrição do produto',
      largura: 300,
      min: 140,
      render: (it) => (
        <span className="text-gray-800" title={it.produto}>
          {it.produto}
        </span>
      ),
      valorOrdenacao: (it) => it.produto,
      valorTexto: (it) => it.produto,
      filtravel: true,
      agrupavel: true,
    },
    {
      key: 'empresa_nome',
      titulo: 'Empresa sem custo',
      largura: 120,
      min: 90,
      render: (it) => <span className="text-gray-600">{nomeLoja(it.empresa, NOMES_EMPRESA)}</span>,
      valorOrdenacao: (it) => nomeLoja(it.empresa, NOMES_EMPRESA),
      valorTexto: (it) => nomeLoja(it.empresa, NOMES_EMPRESA),
      filtravel: true,
      agrupavel: true,
    },
    {
      key: 'data_ultima_venda',
      titulo: 'Data da última venda',
      largura: 118,
      min: 90,
      render: (it) => (
        <span className="tabular-nums text-gray-600">
          {it.data_ultima_venda ? it.data_ultima_venda.split('-').reverse().join('/') : '—'}
        </span>
      ),
      valorOrdenacao: (it) => it.data_ultima_venda || '',
      valorTexto: (it) =>
        it.data_ultima_venda ? it.data_ultima_venda.split('-').reverse().join('/') : '—',
      filtravel: true,
    },
    {
      key: 'custo_atual',
      titulo: 'Custo méd. atual',
      largura: 105,
      min: 80,
      alinhamento: 'right',
      render: (it) => <span className="tabular-nums">{brl(it.custo_atual)}</span>,
      valorOrdenacao: (it) => it.custo_atual,
      valorNumero: (it) => it.custo_atual,
    },
    {
      key: 'custo_cd',
      titulo: 'Custo CD',
      largura: 96,
      min: 70,
      alinhamento: 'right',
      render: (it) => (
        <span className="tabular-nums">
          {it.custo_cd === null || it.custo_cd === undefined ? '—' : brl(it.custo_cd)}
        </span>
      ),
      valorOrdenacao: (it) =>
        it.custo_cd === null || it.custo_cd === undefined ? -1 : it.custo_cd,
      valorNumero: (it) => it.custo_cd,
    },
    {
      key: 'custo_frequente',
      titulo: 'Custo frequente',
      largura: 112,
      min: 80,
      alinhamento: 'right',
      render: (it) => (
        <span className="tabular-nums">
          {it.custo_frequente === null || it.custo_frequente === undefined
            ? '—'
            : brl(it.custo_frequente)}
        </span>
      ),
      valorOrdenacao: (it) =>
        it.custo_frequente === null || it.custo_frequente === undefined ? -1 : it.custo_frequente,
      valorNumero: (it) => it.custo_frequente,
    },
    {
      key: 'corrigido',
      titulo: 'Custo corrigido',
      largura: 230,
      min: 180,
      /**
       * DROPDOWN com as duas opções + campo manual.
       * O `select` preenche; o input aceita qualquer valor. Os dois escrevem
       * no MESMO estado, então não divergem.
       */
      render: (it) => {
        const k = String(it.codprod) + '|' + String(it.empresa)
        const semOpcao =
          (it.custo_cd === null || it.custo_cd === undefined || it.custo_cd <= 0) &&
          (it.custo_frequente === null ||
            it.custo_frequente === undefined ||
            it.custo_frequente <= 0)
        return (
          <>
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
                className="h-6 min-w-0 flex-1 rounded border px-1 text-[11px]"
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
          </>
        )
      },
      valorOrdenacao: (it) => {
        const k = String(it.codprod) + '|' + String(it.empresa)
        return num(escolhas[k] ?? '')
      },
    },
    {
      key: 'gravar',
      titulo: 'Gravar',
      largura: 84,
      min: 70,
      render: (it) => {
        const k = String(it.codprod) + '|' + String(it.empresa)
        return (
          <button
            type="button"
            disabled={salvando === k}
            onClick={() => void salvar(it)}
            className="rounded px-2 py-0.5 text-[11px] font-medium text-white disabled:opacity-50"
            style={{ background: '#047857' }}
          >
            {salvando === k ? '…' : 'Gravar'}
          </button>
        )
      },
    },
  ]

  return (
    /**
     * a1 — O PAINEL SUBSTITUI A TELA.
     * Não é mais `mx-4 my-2` (que empurrava a grade N2 para baixo): ocupa a
     * área inteira do conteúdo e a grade anterior sai de cena enquanto ele
     * está aberto. Quem controla isso é o pai, que troca o ramo renderizado.
     */
    <div className="flex flex-col h-full min-h-0 bg-white">
      {/* cabeçalho do painel — fica fora da rolagem da grade */}
      <div
        className="flex items-center gap-2 px-3 py-2 border-b shrink-0"
        style={{ borderColor: '#E5E7EB', background: '#FFFBEB' }}
      >
        <AlertTriangle className="h-3.5 w-3.5" style={{ color: '#B45309' }} />
        <span className="text-[12px] font-semibold text-gray-800">Corrigir custo</span>
        <span className="text-[11px] text-gray-500">{itens.length} produto(s) sem custo</span>
        {/**
         * a3 — "Gravar todos" NÃO mora mais aqui.
         * Ficou só no cabeçalho da GRADE (última coluna), como o print pediu.
         * O botão da caixa amarela foi removido nesta entrega.
         */}
        <button
          type="button"
          onClick={onFechar}
          className="ml-auto text-gray-400 hover:text-gray-700"
          aria-label="Fechar painel de correção"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {erro && <div className="px-3 py-2 text-[11px] text-red-700 bg-red-50 shrink-0">{erro}</div>}
      {msg && (
        <div className="px-3 py-2 text-[11px] text-emerald-800 bg-emerald-50 shrink-0">{msg}</div>
      )}
      {gravandoTodos && progresso && (
        <div className="px-3 py-2 text-[11px] text-gray-600 bg-gray-50 shrink-0">
          Gravando {progresso.feito}/{progresso.total}…
        </div>
      )}

      {carregando ? (
        /**
         * BARRA DE PROGRESSO REAL — item a, 25/12/2026.
         * Antes havia um spinner girando sem número. Agora a barra mostra o
         * % de ETAPAS CONCLUÍDAS que o backend grava em `sankhya_cache`, no
         * mesmo padrão do card Faturamento (etapa/total, não animação).
         * O percentual fica DENTRO da barra, como o dono pediu.
         */
        <div className="flex-1 min-h-0 overflow-auto px-4 py-6">
          <BarraProgresso
            rotulo="Corrigir custo"
            etapa={progPct}
            total={100}
            detalhe={progEtapa}
            alturaMin={220}
          />
        </div>
      ) : itens.length === 0 ? (
        <div className="px-3 py-6 text-center text-[11.5px] text-gray-500 flex items-center justify-center gap-2">
          <AlertTriangle className="h-3.5 w-3.5" />
          Nenhum produto sem custo nesta seleção.
        </div>
      ) : (
        /* a2 — a grade padrão do sistema: cabeçalho fixo, ordenável,
           redimensionável, reorganizável e persistida por usuário. */
        <div className="flex-1 min-h-0 px-2 pb-1">
          <GridConfiguravel
            generico={null as unknown as CorrigirItem}
            id="casafruti-corrigir-custo"
            colunas={colunas}
            linhas={itens}
            chaveLinha={(it) => String(it.codprod) + '|' + String(it.empresa)}
            alturaMax={520}
            vazio="Nenhum produto sem custo nesta seleção."
            /**
             * a3 — O ÚNICO "Gravar todos" do painel.
             * O dono: "Remover na caixa amarela o botão 'gravar todos' ... e
             * manter o botão 'gravar todos' somente no cabeçalho da grade
             * (print anexo)". A caixa amarela é o cabeçalho do PAINEL (o de
             * cima); este fica no cabeçalho da GRADE, colado nas colunas.
             */
            barraTopo={
              <div className="flex items-center gap-2">
                <span className="text-[10.5px] text-gray-500">
                  {itens.length} produto(s) ·{' '}
                  {
                    itens.filter((it) => {
                      const k = String(it.codprod) + '|' + String(it.empresa)
                      return num(escolhas[k] ?? '') > 0
                    }).length
                  }{' '}
                  com custo a gravar
                </span>
                <button
                  type="button"
                  onClick={() => void gravarTodos()}
                  disabled={gravandoTodos || carregando || itens.length === 0}
                  className="ml-auto inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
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
              </div>
            }
          />
        </div>
      )}

      <div
        className="px-3 py-1.5 text-[10.5px] text-gray-500 border-t shrink-0"
        style={{ borderColor: '#E5E7EB' }}
      >
        O custo gravado vale imediatamente em todas as telas do PGE. A gravação no Sankhya
        (TGFCUS.CUSSEMICM / CUSREP) fica pendente até a sincronização.
      </div>
    </div>
  )
}
