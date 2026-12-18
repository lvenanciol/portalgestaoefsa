/**
 * CABEÇALHO CONFIGURÁVEL — colunas redimensionáveis, reordenáveis e renomeáveis
 * ============================================================================
 * 18/12/2026 — item 4 da varredura de pendências do dono.
 *
 * POR QUE ESTE ARQUIVO EXISTE, e não é o `GridConfiguravel`
 * --------------------------------------------------------
 * O requisito do dono, repetido em toda rodada: "colunas de TODAS as telas
 * redimensionáveis e reorganizáveis por arrasto, ordenáveis por clique no
 * cabeçalho, persistidas por usuário logado".
 *
 * A tela de Documentos NÃO é uma grade de registros simples como as do
 * Casafruti: ela tem checkbox de seleção em lote na primeira coluna, menu de
 * ações por linha (Abrir / Editar / Anexar / Histórico / Excluir seguro) na
 * última, linha inteira clicável que abre o detalhe, e ~25 colunas dinâmicas
 * por tipo de documento em 6 abas distintas. Trocar a tabela pelo
 * `GridConfiguravel` jogaria fora a seleção em lote e o fluxo de exclusão
 * segura — risco desproporcional ao ganho.
 *
 * ENTÃO: o que faltava era só o CABEÇALHO se comportar como o das outras telas.
 * Este arquivo entrega isso sem tocar no corpo da tabela:
 *
 *  · arrastar a borda da coluna → redimensiona
 *  · arrastar o título → reordena
 *  · duplo clique no título → renomeia
 *  · duplo clique na borda → largura volta ao padrão
 *  · tudo persistido por usuário logado, no mesmo backend das outras grades
 *    (`preferencias_grade`) e com o mesmo localStorage `grid:<email>@<id>`,
 *    então a preferência acompanha a pessoa entre navegadores.
 *
 * O estado vive num hook só, e o componente pai continua dono do `<table>`.
 */

import { useCallback, useEffect, useRef, useState } from 'react'

export interface ConfigCabecalho {
  ordem: string[]
  larguras: Record<string, number>
  rotulos: Record<string, string>
}

const PREFIXO = 'grid:'

/** identidade de quem está logado — mesma chave das outras grades */
function chaveDoUsuario(id: string): string {
  let quem = 'anon'
  try {
    const u = (window as any).__pgeUserEmail
    if (u) quem = String(u).toLowerCase()
    else {
      const bruto = localStorage.getItem('pocketbase_auth')
      if (bruto) {
        const j = JSON.parse(bruto)
        const e = j?.model?.email || j?.record?.email
        if (e) quem = String(e).toLowerCase()
      }
    }
  } catch (_) {
    /* sem identidade legível: usa anon */
  }
  return quem + '@' + id
}

function lerLocal(id: string): Partial<ConfigCabecalho> {
  try {
    const nova = localStorage.getItem(PREFIXO + chaveDoUsuario(id))
    if (nova) return JSON.parse(nova)
    const antiga = localStorage.getItem(PREFIXO + id)
    return antiga ? JSON.parse(antiga) : {}
  } catch (_) {
    return {}
  }
}

function gravarLocal(id: string, cfg: ConfigCabecalho) {
  try {
    localStorage.setItem(PREFIXO + chaveDoUsuario(id), JSON.stringify(cfg))
  } catch (_) {
    /* localStorage indisponível — segue sem persistir */
  }
}

/**
 * PERSISTÊNCIA NO SERVIDOR — a mesma coleção das outras grades.
 *
 * Existe porque o localStorage é POR NAVEGADOR: o dono ajusta no notebook do
 * escritório e no celular não vê. `preferencias_grade` guarda por
 * `usuario + grade_id` e acompanha a pessoa.
 *
 * Falha de rede nunca quebra a tela: cai de volta no localStorage, que já foi
 * gravado antes.
 */
async function lerServidor(id: string): Promise<Partial<ConfigCabecalho> | null> {
  try {
    const { default: pb } = await import('@/lib/pocketbase/client')
    if (!pb.authStore.isValid) return null
    const uid = pb.authStore.model?.id
    if (!uid) return null
    const filtro = encodeURIComponent(`usuario = "${uid}" && grade_id = "${id}"`)
    const r = await pb.send(
      `/api/collections/preferencias_grade/records?perPage=1&filter=${filtro}`,
      { method: 'GET' },
    )
    const reg = (r?.items || [])[0]
    if (!reg || !reg.config) return null
    return JSON.parse(String(reg.config))
  } catch (_) {
    return null
  }
}

async function gravarServidor(id: string, cfg: ConfigCabecalho): Promise<void> {
  try {
    const { default: pb } = await import('@/lib/pocketbase/client')
    if (!pb.authStore.isValid) return
    const uid = pb.authStore.model?.id
    if (!uid) return
    const filtro = encodeURIComponent(`usuario = "${uid}" && grade_id = "${id}"`)
    const r = await pb.send(
      `/api/collections/preferencias_grade/records?perPage=1&filter=${filtro}`,
      { method: 'GET' },
    )
    const existente = (r?.items || [])[0]
    const corpo = {
      usuario: uid,
      grade_id: id,
      config: JSON.stringify(cfg),
      origem: 'grid',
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
    /* sem servidor: a preferência local continua valendo */
  }
}

/**
 * O ESTADO DO CABEÇALHO.
 *
 * `ids` são as colunas na ordem do código. A ordem EFETIVA é a salva, filtrada
 * pelos ids que ainda existem (uma coluna que sumiu do código não pode deixar
 * buraco) e completada com as novas no fim, preservando a posição relativa do
 * código — a mesma regra que fechou o item 3 do Inventário.
 */
export function useConfigCabecalho(id: string, ids: string[]) {
  const [ordem, setOrdem] = useState<string[]>(ids)
  const [larguras, setLarguras] = useState<Record<string, number>>({})
  const [rotulos, setRotulos] = useState<Record<string, string>>({})
  /**
   * ESPELHO DO ESTADO EM REF — 18/12/2026.
   * As mutações precisam do valor ATUAL fora do render. Antes eu chamava
   * `persistir` DENTRO do updater do `setState` (`setOrdem(atual => {...})`),
   * o que é efeito colateral em updater: o React pode executar o updater duas
   * vezes, e a gravação lia estado velho. MEDIDO no navegador: o arrasto de
   * coluna não gravava a nova ordem, enquanto largura e rótulo gravavam.
   * Agora cada mutação calcula o próximo valor a partir do ref e persiste UMA
   * vez, fora do updater.
   */
  const refOrdem = useRef<string[]>(ids)
  const refLarguras = useRef<Record<string, number>>({})
  const refRotulos = useRef<Record<string, string>>({})
  /** já buscou do servidor uma vez — evita laço */
  const buscou = useRef(false)
  /** o usuário mexeu: o servidor não pode mais sobrescrever */
  const mexeu = useRef(false)

  const aplicar = useCallback(
    (cfg: Partial<ConfigCabecalho>) => {
      if (Array.isArray(cfg.ordem) && cfg.ordem.length) {
        const validos = cfg.ordem.filter((k) => ids.indexOf(k) >= 0)
        const faltando = ids.filter((k) => validos.indexOf(k) < 0)
        if (validos.length) {
          const efetiva = validos.concat(faltando)
          setOrdem(efetiva)
          refOrdem.current = efetiva
        }
      }
      if (cfg.larguras && Object.keys(cfg.larguras).length) {
        setLarguras(cfg.larguras)
        refLarguras.current = cfg.larguras
      }
      if (cfg.rotulos && Object.keys(cfg.rotulos).length) {
        setRotulos(cfg.rotulos)
        refRotulos.current = cfg.rotulos
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ids.join(',')],
  )

  /** 1ª montagem: local primeiro (instantâneo), servidor depois */
  useEffect(() => {
    const local = lerLocal(id)
    if (local && (local.ordem || local.larguras || local.rotulos)) aplicar(local)
    if (buscou.current) return
    buscou.current = true
    void (async () => {
      const srv = await lerServidor(id)
      /**
       * O SERVIDOR NÃO SOBRESCREVE O QUE O USUÁRIO ACABOU DE FAZER.
       *
       * Esta é a mesma guarda que fechou o item do Inventário: a resposta do
       * servidor é assíncrona e chegava DEPOIS do arrasto, desfazendo o
       * ajuste na frente do usuário. `mexeu` desliga a sobrescrita para
       * sempre nesta sessão de tela.
       */
      if (!srv || mexeu.current) return
      aplicar(srv)
    })()
  }, [id, aplicar])

  const persistir = useCallback(
    (prox: ConfigCabecalho) => {
      mexeu.current = true
      gravarLocal(id, prox)
      void gravarServidor(id, prox)
    },
    [id],
  )

  const estadoAtual = useCallback(
    (): ConfigCabecalho => ({ ordem, larguras, rotulos }),
    [ordem, larguras, rotulos],
  )

  const mover = useCallback(
    (de: string, para: string) => {
      if (de === para) return
      const atual = refOrdem.current
      const idx = atual.indexOf(de)
      const alvo = atual.indexOf(para)
      if (idx < 0 || alvo < 0) return
      const proximo = atual.slice()
      proximo.splice(idx, 1)
      proximo.splice(alvo, 0, de)
      refOrdem.current = proximo
      setOrdem(proximo)
      persistir({ ordem: proximo, larguras: refLarguras.current, rotulos: refRotulos.current })
    },
    [persistir],
  )

  const largura = useCallback((col: string, padrao: number) => {
    const v = refLarguras.current[col]
    return typeof v === 'number' && v > 0 ? v : padrao
  }, [])

  const definirLargura = useCallback(
    (col: string, px: number) => {
      const valor = Math.max(48, Math.round(px))
      const proximo = { ...refLarguras.current, [col]: valor }
      refLarguras.current = proximo
      setLarguras(proximo)
      persistir({ ordem: refOrdem.current, larguras: proximo, rotulos: refRotulos.current })
    },
    [persistir],
  )

  const limparLargura = useCallback(
    (col: string) => {
      if (!(col in refLarguras.current)) return
      const proximo = { ...refLarguras.current }
      delete proximo[col]
      refLarguras.current = proximo
      setLarguras(proximo)
      persistir({ ordem: refOrdem.current, larguras: proximo, rotulos: refRotulos.current })
    },
    [persistir],
  )

  const renomear = useCallback(
    (col: string, texto: string) => {
      const limpo = String(texto || '').trim()
      const proximo = { ...refRotulos.current }
      if (limpo) proximo[col] = limpo
      else delete proximo[col]
      refRotulos.current = proximo
      setRotulos(proximo)
      persistir({ ordem: refOrdem.current, larguras: refLarguras.current, rotulos: proximo })
    },
    [persistir],
  )

  const rotulo = useCallback((col: string, padrao: string) => {
    const v = refRotulos.current[col]
    return v && String(v).trim() ? String(v) : padrao
  }, [])

  /** restaurar tudo ao padrão do código */
  const resetar = useCallback(() => {
    refOrdem.current = ids
    refLarguras.current = {}
    refRotulos.current = {}
    setOrdem(ids)
    setLarguras({})
    setRotulos({})
    persistir({ ordem: ids, larguras: {}, rotulos: {} })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.join(','), persistir])

  return {
    ordem,
    mover,
    largura,
    definirLargura,
    limparLargura,
    renomear,
    rotulo,
    resetar,
    /** verdadeiro quando o usuário já ajustou algo (para o rótulo do botão) */
    personalizado: Object.keys(larguras).length > 0 || Object.keys(rotulos).length > 0,
  }
}

/**
 * ALAÇA DE REDIMENSIONAMENTO — 5 px de pega na borda direita do `<th>`.
 *
 * `onMouseDown` captura o ponteiro, mede a largura inicial do `<th>` e aplica o
 * delta. `onDoubleClick` volta ao padrão. `stopPropagation` impede que o
 * arrasto dispare a reordenação da coluna.
 */
export function AlcadoLargura({
  onArrastar,
  onResetar,
}: {
  onArrastar: (px: number) => void
  onResetar: () => void
}) {
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      title="Arraste para redimensionar · duplo clique volta ao padrão"
      className="absolute top-0 right-0 z-10 h-full w-[5px] cursor-col-resize select-none hover:bg-emerald-400/60"
      onMouseDown={(ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        const th = (ev.currentTarget as HTMLElement).parentElement
        const inicio = ev.clientX
        const larguraInicial = th ? th.getBoundingClientRect().width : 120
        const mover = (e: MouseEvent) => {
          onArrastar(larguraInicial + (e.clientX - inicio))
        }
        const soltar = () => {
          window.removeEventListener('mousemove', mover)
          window.removeEventListener('mouseup', soltar)
        }
        window.addEventListener('mousemove', mover)
        window.addEventListener('mouseup', soltar)
      }}
      onDoubleClick={(ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        onResetar()
      }}
      onClick={(ev) => ev.stopPropagation()}
    />
  )
}
