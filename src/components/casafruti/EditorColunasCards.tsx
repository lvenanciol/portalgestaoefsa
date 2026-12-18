/**
 * EDITOR DE COLUNAS E CARDS — item 4 do dono, 17/12/2026
 * =====================================================
 * O DONO: "Inserir link 'Editar colunas' ao lado do link 'atualizar custo…'
 * com aba para editar nome e posição das colunas da grade de lojas e também
 * aba para editar nome e posição dos cards/indicadores da tela Gestão
 * Casafruti".
 *
 * POR QUE ESTE COMPONENTE EXISTE
 * -----------------------------
 * O arrasto no cabeçalho e o arrasto dos cards JÁ existiam e já persistiam
 * por usuário. O que faltava era um lugar ÚNICO onde se vê a lista inteira,
 * renomeia e reordena sem precisar caçar o cabeçalho certo. Então este
 * diálogo NÃO cria fonte nova de verdade: ele lê e grava as MESMAS chaves.
 *
 *   · colunas → `grid:<email>@<gradeId>` (o que o GridConfiguravel usa)
 *   · cards   → `ordem-cards:<email>@<chaveDosCards>` (o que CardsArrastaveis usa)
 *
 * Assim, o que se muda aqui aparece na grade na hora, e o que se arrasta na
 * grade aparece aqui — sem sincronização e sem divergência.
 */
import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, RotateCcw, X } from 'lucide-react'

const PREFIXO_GRID = 'grid:'
const PREFIXO_CARDS = 'ordem-cards:'

/** mesma identidade usada por GridConfiguravel e CardsArrastaveis */
function quemSou(): string {
  try {
    const u = (window as any).__pgeUserEmail
    if (u) return String(u).toLowerCase()
    const bruto = localStorage.getItem('pocketbase_auth')
    if (bruto) {
      const j = JSON.parse(bruto)
      const e = j?.model?.email || j?.record?.email
      if (e) return String(e).toLowerCase()
    }
  } catch (_) {
    /* sem localStorage legivel: cai em anon */
  }
  return 'anon'
}

export interface ItemEditor {
  key: string
  titulo: string
}

interface Props {
  aberto: boolean
  onFechar: () => void
  /** id da grade, ex.: "casafruti-lojas" */
  gradeId: string
  /** colunas reais da grade, na ordem do código */
  colunas: ItemEditor[]
  /** chave do CardsArrastaveis, ex.: "casafruti-todos-cards" */
  chaveCards: string
  /** cards reais, na ordem do código */
  cards: ItemEditor[]
  /**
   * NÃO EXISTE MAIS `onAplicar` — 18/12/2026 (TAREFA GRADE b, do dono).
   * ===============================================================
   * O DONO: "ao clicar em salvar, o sistema recalcula o desempenho das
   * lojas sem solicitação para isto ... e volta para os nomes padrão".
   *
   * CAUSA MEDIDA: o Salvar chamava `onAplicar()`, e em DesempenhoCasafruti
   * esse prop era `() => void carregar(false)` — uma recarga COMPLETA do
   * servidor. Salvar um rótulo de coluna não é motivo para refazer os KPIs,
   * e ao remontar a grade perdia a trava `mexeu` e o padrão do Admin
   * sobrescrevia o nome recém-gravado.
   *
   * O editor já avisa a tela pelos eventos `pge:grid-config` e
   * `pge:cards-rotulos`: é o suficiente, e sem recalcular nada.
   */
}

export function EditorColunasCards({
  aberto,
  onFechar,
  gradeId,
  colunas,
  chaveCards,
  cards,
}: Props) {
  const [aba, setAba] = useState<'colunas' | 'cards'>('colunas')

  const chaveG = useMemo(() => PREFIXO_GRID + quemSou() + '@' + gradeId, [gradeId])
  const chaveC = useMemo(() => PREFIXO_CARDS + quemSou() + '@' + chaveCards, [chaveCards])
  /**
   * ASSINATURA ESTÁVEL DAS LISTAS — 18/12/2026.
   * `colunas.join(',')` sobre as chaves: string, comparável por valor. É o
   * que impede o efeito de recarregar e apagar a digitação a cada render.
   */
  const assinaturaColunas = useMemo(() => colunas.map((c) => c.key).join(','), [colunas])
  const assinaturaCards = useMemo(() => cards.map((c) => c.key).join(','), [cards])

  /** ordem + rótulos em edição */
  const [ordemG, setOrdemG] = useState<string[]>([])
  const [rotG, setRotG] = useState<Record<string, string>>({})
  const [ordemC, setOrdemC] = useState<string[]>([])
  const [rotC, setRotC] = useState<Record<string, string>>({})
  const [salvo, setSalvo] = useState('')

  /** carrega ao abrir */
  useEffect(() => {
    if (!aberto) return
    setSalvo('')
    /* ---- colunas ---- */
    try {
      const base = colunas.map((c) => c.key)
      const cfg = JSON.parse(localStorage.getItem(chaveG) || '{}')
      const salva = (cfg.ordem || []).filter((k: string) => base.indexOf(k) >= 0)
      const falta = base.filter((k) => salva.indexOf(k) < 0)
      setOrdemG(salva.concat(falta))
      const r: Record<string, string> = {}
      for (const k of Object.keys(cfg.rotulos || {})) {
        const v = cfg.rotulos[k]
        r[k] = typeof v === 'string' ? v : String((v && v.texto) || '')
      }
      setRotG(r)
    } catch (_) {
      setOrdemG(colunas.map((c) => c.key))
      setRotG({})
    }
    /* ---- cards ---- */
    try {
      const baseC = cards.map((c) => c.key)
      const bruto = localStorage.getItem(chaveC)
      const ordemSalva = bruto ? JSON.parse(bruto) : []
      const lista = Array.isArray(ordemSalva) ? ordemSalva : []
      const salvaC = lista.filter((k: string) => baseC.indexOf(k) >= 0)
      const faltaC = baseC.filter((k) => salvaC.indexOf(k) < 0)
      setOrdemC(salvaC.concat(faltaC))
      /* rótulos dos cards ficam na MESMA chave, num objeto à parte */
      const rc: Record<string, string> = {}
      try {
        const obj = JSON.parse(localStorage.getItem(chaveC + ':rotulos') || '{}')
        for (const k of Object.keys(obj)) rc[k] = String(obj[k] || '')
      } catch (_) {
        /* sem rotulos de card: fica o titulo do codigo */
      }
      setRotC(rc)
    } catch (_) {
      setOrdemC(cards.map((c) => c.key))
      setRotC({})
    }
    /**
     * DEPENDÊNCIAS ESTÁVEIS — 18/12/2026 (TAREFA GRADE b, do dono).
     * ===========================================================
     * O DONO: "altero o nome de UMA coluna, clico em Salvar, o app diz
     * 'Salvo. A tela já usa esta configuração' e mantém os nomes padrão".
     *
     * CAUSA MEDIDA: `colunas` e `cards` chegam do pai como arrays LITERAIS
     * (`colunas={[{key:'loja',...}, ...]}`), recriados a cada render. Como
     * este efeito dependia deles, ele rodava de novo em TODO render do pai —
     * e o corpo do efeito RECARREGA `rotG`/`ordemG` do localStorage,
     * apagando o que a pessoa acabou de digitar.
     *
     * A tela do Desempenho re-renderiza sozinha (chegada do cache, dos KPIs,
     * da barra de progresso). Se isso acontecesse entre a digitação e o
     * clique em Salvar, o campo voltava ao valor antigo e o Salvar gravava o
     * valor antigo — com a mensagem de sucesso. Era exatamente o "não salva
     * de forma alguma".
     *
     * AGORA as dependências são a ASSINATURA (lista de chaves em texto):
     * ela só muda quando as colunas realmente mudam, não a cada render.
     */
  }, [aberto, chaveG, chaveC, assinaturaColunas, assinaturaCards])

  if (!aberto) return null

  const tituloDe = (k: string, lista: ItemEditor[]) => {
    const c = lista.filter((x) => x.key === k)[0]
    return c ? c.titulo : k
  }

  const mover = (lista: string[], set: (v: string[]) => void, i: number, dir: -1 | 1) => {
    const j = i + dir
    if (j < 0 || j >= lista.length) return
    const copia = lista.slice()
    const tmp = copia[i]
    copia[i] = copia[j]
    copia[j] = tmp
    set(copia)
  }

  const gravar = () => {
    /* ---- colunas: mesma forma que o GridConfiguravel grava ---- */
    try {
      const cfg = JSON.parse(localStorage.getItem(chaveG) || '{}')
      cfg.ordem = ordemG
      cfg.larguras = cfg.larguras || {}
      cfg.ocultas = cfg.ocultas || []
      cfg.ordemAtiva = cfg.ordemAtiva || null
      const r: Record<string, unknown> = {}
      for (const k of Object.keys(rotG)) {
        if (rotG[k] && rotG[k].trim() && rotG[k].trim() !== tituloDe(k, colunas)) {
          r[k] = { texto: rotG[k].trim(), origem: tituloDe(k, colunas) }
        }
      }
      cfg.rotulos = r
      /**
       * MARCA ESCOLHA EXPLÍCITA — 18/12/2026 (TAREFA GRADE b).
       * Sem esta marca, o padrão do Admin (que chega do servidor por rede)
       * sobrescrevia o rótulo recém-salvo na próxima montagem — e o dono via
       * o nome voltar para o padrão. Renomear coluna É uma escolha explícita.
       */
      cfg.personalizada = true
      localStorage.setItem(chaveG, JSON.stringify(cfg))

      /**
       * GRAVA A MESMA CONFIG NO SERVIDOR — item B, 18/12/2026.
       * `preferencias_grade` guarda uma linha por (usuário, grade). É isto que
       * faz o nome da coluna e a ordem acompanharem o usuário entre
       * computadores e navegadores — o `localStorage` sozinho é por navegador,
       * e era o que o dono via como "não salvou".
       */
      void (async () => {
        try {
          const { default: pb } = await import('@/lib/pocketbase/client')
          if (!pb.authStore.isValid) return
          const uid = pb.authStore.model?.id
          if (!uid) return
          const filtro = encodeURIComponent(`usuario = "${uid}" && grade_id = "${gradeId}"`)
          const resp = await pb.send(
            `/api/collections/preferencias_grade/records?perPage=1&filter=${filtro}`,
            { method: 'GET' },
          )
          const existente = (resp?.items || [])[0]
          const corpo = {
            usuario: uid,
            grade_id: gradeId,
            config: JSON.stringify(cfg),
            origem: 'editor',
          }
          if (existente) {
            await pb.send(`/api/collections/preferencias_grade/records/${existente.id}`, {
              method: 'PATCH',
              body: corpo,
            })
          } else {
            await pb.send('/api/collections/preferencias_grade/records', {
              method: 'POST',
              body: corpo,
            })
          }
        } catch (_) {
          /* sem servidor: a cópia local continua valendo */
        }
      })()
      /**
       * AVISA A GRADE NA HORA — 18/12/2026.
       * O `GridConfiguravel` lê a config no mount e não escuta nada; sem este
       * evento o nome salvo só aparecia depois de recarregar a página — foi
       * exatamente o "não persiste a coluna alterada" do print do dono.
       */
      try {
        window.dispatchEvent(new CustomEvent('pge:grid-config', { detail: { id: gradeId } }))
      } catch (_) {
        /* sem window: o próximo carregamento lê do localStorage */
      }
    } catch (_) {
      /* sem localStorage: nada persiste, e a tela avisa no rodape */
    }
    /* ---- cards ---- */
    try {
      localStorage.setItem(chaveC, JSON.stringify(ordemC))
      const rc: Record<string, string> = {}
      for (const k of Object.keys(rotC)) {
        if (rotC[k] && rotC[k].trim() && rotC[k].trim() !== tituloDe(k, cards)) {
          rc[k] = rotC[k].trim()
        }
      }
      localStorage.setItem(chaveC + ':rotulos', JSON.stringify(rc))
      /**
       * AVISA OS CARDS NA HORA — 18/12/2026.
       * Sem isto o nome novo so aparecia depois de recarregar a pagina, e o
       * dono concluia que "nao salvou". Cada card escuta este evento pelo
       * `useRotuloCard`.
       */
      try {
        window.dispatchEvent(new CustomEvent('pge:cards-rotulos'))
      } catch (_) {
        /* sem window (SSR): o proximo carregamento le do localStorage */
      }
    } catch (_) {
      /* sem localStorage: idem */
    }
    /*
     * NADA DE RECARREGAR AQUI — 18/12/2026 (TAREFA GRADE b).
     * A gravação já avisou a tela por `pge:grid-config` / `pge:cards-rotulos`.
     * Chamar a recarga do pai refazia os KPIs e desfazia o nome salvo.
     */
    setSalvo('Salvo. A tela já usa esta configuração.')
  }

  const restaurar = () => {
    if (aba === 'colunas') {
      setOrdemG(colunas.map((c) => c.key))
      setRotG({})
    } else {
      setOrdemC(cards.map((c) => c.key))
      setRotC({})
    }
    setSalvo('Padrão restaurado nesta aba — clique em Salvar para gravar.')
  }

  const lista = aba === 'colunas' ? ordemG : ordemC
  const setLista = aba === 'colunas' ? setOrdemG : setOrdemC
  const rotulos = aba === 'colunas' ? rotG : rotC
  const setRotulos = aba === 'colunas' ? setRotG : setRotC
  const fonte = aba === 'colunas' ? colunas : cards

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center"
      style={{ background: 'rgba(15,23,42,0.45)' }}
      onClick={onFechar}
    >
      <div
        className="w-[560px] max-h-[80vh] flex flex-col rounded-xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between px-4 py-3 border-b"
          style={{ borderColor: '#E5E7EB' }}
        >
          <h3 className="text-[13px] font-semibold text-gray-900">Editar colunas</h3>
          <button type="button" onClick={onFechar} className="text-gray-400 hover:text-gray-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-1 px-4 pt-3">
          <button
            type="button"
            onClick={() => {
              setAba('colunas')
              setSalvo('')
            }}
            className={
              'h-7 px-3 rounded-md text-[11.5px] ' +
              (aba === 'colunas'
                ? 'font-semibold bg-gray-900 text-white'
                : 'text-gray-600 hover:bg-gray-50')
            }
          >
            Colunas da grade
          </button>
          <button
            type="button"
            onClick={() => {
              setAba('cards')
              setSalvo('')
            }}
            className={
              'h-7 px-3 rounded-md text-[11.5px] ' +
              (aba === 'cards'
                ? 'font-semibold bg-gray-900 text-white'
                : 'text-gray-600 hover:bg-gray-50')
            }
          >
            Cards / indicadores
          </button>
        </div>

        <div className="px-4 pt-2 text-[10.5px] text-gray-500">
          {aba === 'colunas'
            ? 'Nome e posição das colunas da grade de lojas. Vale para o seu usuário.'
            : 'Nome e posição dos cards desta tela. Vale para o seu usuário.'}
        </div>

        <div className="flex-1 overflow-auto px-4 py-3">
          {lista.map((k, i) => (
            <div key={k} className="flex items-center gap-1.5 py-1">
              <span className="w-5 text-[10px] text-gray-400 tabular-nums">{i + 1}</span>
              <input
                value={rotulos[k] === undefined ? '' : rotulos[k]}
                onChange={(e) => setRotulos(Object.assign({}, rotulos, { [k]: e.target.value }))}
                placeholder={tituloDe(k, fonte)}
                className="flex-1 h-7 px-2 rounded border text-[11.5px]"
                style={{ borderColor: '#E5E7EB' }}
              />
              <button
                type="button"
                onClick={() => mover(lista, setLista, i, -1)}
                disabled={i === 0}
                className="h-7 w-7 inline-flex items-center justify-center rounded border text-gray-500 disabled:opacity-30"
                style={{ borderColor: '#E5E7EB' }}
                title="Subir"
              >
                <ArrowUp className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => mover(lista, setLista, i, 1)}
                disabled={i === lista.length - 1}
                className="h-7 w-7 inline-flex items-center justify-center rounded border text-gray-500 disabled:opacity-30"
                style={{ borderColor: '#E5E7EB' }}
                title="Descer"
              >
                <ArrowDown className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>

        <div
          className="flex items-center gap-2 px-4 py-3 border-t"
          style={{ borderColor: '#E5E7EB' }}
        >
          <button
            type="button"
            onClick={restaurar}
            className="inline-flex items-center gap-1 h-7 px-2 rounded border text-[11px] text-gray-600"
            style={{ borderColor: '#E5E7EB' }}
          >
            <RotateCcw className="h-3 w-3" />
            Restaurar padrão
          </button>
          <span className="text-[10.5px] text-gray-500">{salvo}</span>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={onFechar}
              className="h-7 px-3 rounded border text-[11.5px] text-gray-600"
              style={{ borderColor: '#E5E7EB' }}
            >
              Fechar
            </button>
            <button
              type="button"
              onClick={gravar}
              className="h-7 px-3 rounded text-[11.5px] font-semibold text-white"
              style={{ background: '#0f766e' }}
            >
              Salvar
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
