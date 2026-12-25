/**
 * NOME DA LOJA CASAFRUTI — HOOK ÚNICO DO FRONT
 * =============================================
 * TAREFA DO DONO (25/12/2026):
 *   "Nas telas e subtelas da tela 'gestão casafruti' o nome das empresas/lojas
 *    CASAFRUTI em todas as grades/telas/filtros devem exibir o nome abreviado
 *    na tela 'cadastro lojas'."
 *
 * POR QUE UM HOOK E NÃO UM MAPA EM CADA COMPONENTE
 * ------------------------------------------------
 * O nome da loja aparecia em 7 componentes, cada um com o seu mapa fixo —
 * `NOMES_EMPRESA`, `NOMES_LOJA`, `NOMES`, o `mapaNomes` da rota… Três
 * consequências medidas nesta sessão:
 *   · "PRAIA DE ITAPARICA" num componente e "P. ITAPARICA" em outro;
 *   · "LOJA 14" num e "CONDE DE BONFIM" em outro;
 *   · e, no fim, o dono pediu o ABREVIADO — que nenhum deles tinha.
 *
 * Agora todos leem a MESMA fonte: a rota `/casafruti/nomes-lojas`, que
 * combina `loja_abreviado` (o apelido do dono) com `casafruti_loja_tipo`.
 * Um pedido por sessão; todas as telas compartilham a resposta.
 *
 * USO
 *   const { nomeLoja } = useNomesLojas()
 *   nomeLoja(8)            // 'RIO 2'
 *   nomeLoja(l.codemp)     // funciona com string também
 */
import { useEffect, useState } from 'react'
import pb from '@/lib/pocketbase/client'

/** cache de módulo — sobrevive à navegação entre telas na mesma sessão */
let cache: Record<string, string> | null = null
let carregando: Promise<Record<string, string>> | null = null
const ouvintes = new Set<(m: Record<string, string>) => void>()

/**
 * INVaLIDAÇÃO — quando o dono grava um abreviado em Cadastro de Lojas, as
 * outras telas precisam do nome novo sem recarregar a página. Quem grava
 * chama `invalidarNomesLojas()`.
 */
export function invalidarNomesLojas() {
  cache = null
  carregando = null
}

function carregar(): Promise<Record<string, string>> {
  if (cache) return Promise.resolve(cache)
  if (carregando) return carregando
  carregando = pb
    .send('/backend/v1/casafruti/nomes-lojas', { method: 'GET' })
    .then((r: any) => {
      const m = (r && r.nomes) || {}
      cache = m
      ouvintes.forEach((f) => {
        try {
          f(m)
        } catch (_eOuvinte) {
          /* um ouvinte quebrado (componente desmontando) não pode impedir os
             outros de receber o nome novo */
        }
      })
      return m
    })
    .catch(() => {
      /* sem rede o nome cai no fallback do componente — nunca quebra a tela */
      carregando = null
      return {} as Record<string, string>
    })
  return carregando
}

export function useNomesLojas() {
  const [nomes, setNomes] = useState<Record<string, string>>(cache || {})

  useEffect(() => {
    let vivo = true
    ouvintes.add(setNomes)
    if (cache) {
      setNomes(cache)
    } else {
      void carregar().then((m) => {
        if (vivo) setNomes(m)
      })
    }
    return () => {
      vivo = false
      ouvintes.delete(setNomes)
    }
  }, [])

  /**
   * `nomeLoja(8)` → o abreviado. Sem abreviado cai em `reserva` (o mapa que o
   * componente já tinha) e, por último, em "LOJA 8" — nunca em "EMPRESA 8".
   */
  const nomeLoja = (codemp: number | string, reserva?: Record<number, string>): string => {
    const k = String(Number(codemp))
    const doServidor = nomes[k]
    if (doServidor) return doServidor
    if (reserva && reserva[Number(codemp)]) return reserva[Number(codemp)]
    return 'LOJA ' + k
  }

  return { nomes, nomeLoja, pronto: Object.keys(nomes).length > 0 }
}
