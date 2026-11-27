import { useState } from 'react'
import { DesempenhoCasafruti } from '@/components/casafruti/DesempenhoCasafruti'
import { CardInventarioCasafruti } from '@/components/casafruti/CardInventario'
import { CardEstoqueCasafruti } from '@/components/casafruti/CardEstoque'
import { CardsPerdasConsumo } from '@/components/casafruti/CardsPerdasConsumo'

/**
 * GESTÃO CASAFRUTI — 26-27/11/2026
 *
 * Pedido original: "Copiar a tela 'Desempenho por unidade' dentro da seção
 * 'Gestão' para nova tela chamada 'Gestão Casafruti', usando a integração
 * Sankhya Casafruti."
 *
 * EVOLUÇÃO (27/11/2026) — por que NÃO é mais a página herdada:
 *
 * O dono foi preciso: "Banco Casafruti não deve ter ad_vendasplv mas, ainda
 * que tenha, a origem faturamento, CMV, cupons, ticket deve vir de TGFCAB e
 * TGFITE."
 *
 * A página herdada (DesempenhoPage) é construída inteira sobre AD_VENDASPLV,
 * AD_RESUMOLOJAS, AD_TKTMEDLOJA e a hierarquia rede/bandeira/supervisor — que
 * não existem nesta base. Adaptá-la significaria reescrever o motor dela.
 *
 * Então esta tela tem os SEUS próprios componentes, todos em Sankhya nativo:
 *   · DesempenhoCasafruti — faturamento/CMV/cupons/ticket de TGFCAB+TGFITE+TGFCUS
 *   · CardInventarioCasafruti — divergência de inventário (TGFCTE)
 *   · CardEstoqueCasafruti — D176 de gestão de estoque
 *
 * O que se preserva do pedido original: a tela existe na seção GESTÃO, com o
 * mesmo propósito (ver o desempenho por unidade) e a mesma linguagem visual.
 * O que muda é a fonte — que era exatamente o que ele pediu.
 */
export default function GestaoCasafrutiPage() {
  const hj = new Date()
  const [ano] = useState(hj.getFullYear())
  const [mes] = useState(hj.getMonth() + 1)

  return (
    <div className="p-4 md:p-6 space-y-5">
      {/* Cabeçalho */}
      <div>
        <h1 className="text-xl font-bold text-gray-900">Gestão Casafruti</h1>
        <p className="text-[12px] text-gray-500 mt-0.5">
          Sankhya Casafruti · cada empresa é uma loja · dados de TGFCAB, TGFITE, TGFCTE e TGFCUS
        </p>
      </div>

      {/* Desempenho — KPIs + lista de empresas */}
      <DesempenhoCasafruti ano={ano} mes={mes} />

      {/* Cards operacionais — todos de dados da Casafruti (TGFCTE/TGFCAB) */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        <CardInventarioCasafruti ano={ano} mes={mes} />
        <CardEstoqueCasafruti ano={ano} mes={mes} />
        {/* PERDAS (CODTIPOPER 1111) e CONSUMO (1109): cards exclusivos,
            porque são saídas fora da venda e têm custo/ação próprios. */}
        <CardsPerdasConsumo ano={ano} mes={mes} />
      </div>
    </div>
  )
}
