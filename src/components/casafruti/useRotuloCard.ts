/**
 * RÓTULO DOS CARDS — item 4 do dono (17/12/2026), corrigido em 18/12/2026
 * ========================================================================
 * O DONO: "o link 'Editar colunas' ... não está salvando somente as alterações
 * e mantendo o que não foi alterado nas 2 abas".
 *
 * CAUSA MEDIDA
 * ------------
 * A aba CARDS grava o nome em `ordem-cards:<email>@<chave>:rotulos` e eu fiz
 * 5 cards lerem esse mapa (`rotuloDoCard` em DesempenhoCasafruti). Os OUTROS 7
 * (Perdas, Consumo, Inventário, Estoques, Despesas, Investimentos, Fluxo) são
 * componentes EXTERNOS, recebidos como `Slot` por prop — o título deles é
 * desenhado DENTRO do componente, que nunca soube do mapa. Renomear esses 7
 * não mudava nada na tela: parecia "não salvar".
 *
 * SOLUÇÃO
 * -------
 * Um Hook (não um Context: este app não tem provider global, e criar um
 * mudaria a árvore de todos os cards) que:
 *   · lê o mapa de rótulos da chave dos cards;
 *   · devolve `nome(id, tituloPadrao)` — o rótulo salvo, ou o padrão;
 *   · escuta o evento `pge:cards-rotulos` para atualizar na hora em que o
 *     editor salva, sem precisar recarregar a página.
 *
 * O editor dispara esse evento; cada card usa o hook e passa a exibir o nome
 * escolhido. Nenhum card precisa saber onde o mapa mora.
 */
import { useEffect, useState } from 'react'

/** identidade do usuário — a MESMA regra do GridConfiguravel e do editor */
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
    /* sem localStorage legível: cai em anon */
  }
  return 'anon'
}

export const EVENTO_ROTULOS = 'pge:cards-rotulos'

/** lê o mapa cru: { idDoCard: "Nome escolhido" } */
export function lerMapaRotulos(chaveCards: string): Record<string, string> {
  try {
    const k = 'ordem-cards:' + quemSou() + '@' + chaveCards + ':rotulos'
    const v = JSON.parse(localStorage.getItem(k) || '{}')
    const out: Record<string, string> = {}
    for (const id of Object.keys(v || {})) {
      const s = String(v[id] || '').trim()
      if (s) out[id] = s
    }
    return out
  } catch (_) {
    return {}
  }
}

/**
 * USO NO CARD:
 *
 *   const nome = useRotuloCard('casafruti-todos-cards')
 *   <h3>{nome('perdas', 'Perdas')}</h3>
 *
 * O `tituloPadrao` é sempre o texto do código: quem nunca renomeou não vê
 * diferença nenhuma.
 */
export function useRotuloCard(chaveCards: string) {
  const [mapa, setMapa] = useState<Record<string, string>>(() => lerMapaRotulos(chaveCards))

  useEffect(() => {
    const recarregar = () => setMapa(lerMapaRotulos(chaveCards))
    /* o editor avisa por este evento quando salva */
    window.addEventListener(EVENTO_ROTULOS, recarregar)
    /* outra aba do navegador mexendo no mesmo usuário */
    const aoStorage = (ev: StorageEvent) => {
      if (ev.key && ev.key.indexOf('ordem-cards:') === 0) recarregar()
    }
    window.addEventListener('storage', aoStorage)
    return () => {
      window.removeEventListener(EVENTO_ROTULOS, recarregar)
      window.removeEventListener('storage', aoStorage)
    }
  }, [chaveCards])

  return function nome(id: string, tituloPadrao: string): string {
    const v = mapa[id]
    return v && v.trim() ? v.trim() : tituloPadrao
  }
}
