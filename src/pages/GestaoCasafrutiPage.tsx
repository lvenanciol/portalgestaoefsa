import { useState } from 'react'
import DesempenhoPage from '@/pages/DesempenhoPage'
import { CardInventarioCasafruti } from '@/components/casafruti/CardInventario'
import { CardEstoqueCasafruti } from '@/components/casafruti/CardEstoque'

/**
 * GESTÃO CASAFRUTI — 26-27/11/2026
 *
 * Pedido do dono: "Copiar a tela 'Desempenho por unidade' dentro da seção
 * 'Gestão' para nova tela chamada 'Gestão Casafruti'. A nova tela deverá
 * utilizar a integração Sankhya Casafruti para alimentar e buscar os dados."
 *
 * DECISÃO DE ARQUITETURA: não copiei as ~5.000 linhas da página.
 * Duas telas com o mesmo código divergem na primeira correção. Em vez disso,
 * a MESMA página recebe `empresaFixa` e propaga para as rotas do backend.
 * Layout, filtros e gráficos idênticos por construção; só a origem do dado
 * muda — que é exatamente o que o dono pediu.
 *
 * CARDS PRÓPRIOS DA CASAFRUTI (27/11/2026)
 * Esta base não tem a hierarquia rede/bandeira/supervisor da Extrafruti, e
 * tem métricas que só existem nela (inventário por loja). Por isso a tela
 * acrescenta uma faixa de cards próprios acima da página herdada.
 */
export default function GestaoCasafrutiPage() {
  const hj = new Date()
  const [ano] = useState(hj.getFullYear())
  const [mes] = useState(hj.getMonth() + 1)

  return (
    <div className="space-y-4">
      {/* Faixa de cards exclusivos da base Casafruti */}
      <div className="px-4 md:px-6 pt-4">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          <CardInventarioCasafruti ano={ano} mes={mes} />
          <CardEstoqueCasafruti ano={ano} mes={mes} />
        </div>
      </div>

      {/* Página herdada (Desempenho por Unidade) com a empresa fixa */}
      <DesempenhoPage empresaFixa="casafruti" />
    </div>
  )
}
