import { useApp } from '@/context/AppContext'
import { DesempenhoCasafruti } from '@/components/casafruti/DesempenhoCasafruti'
import { CardInventarioCasafruti } from '@/components/casafruti/CardInventario'
import { CardEstoqueCasafruti } from '@/components/casafruti/CardEstoque'
import { CardPerdas, CardConsumo } from '@/components/casafruti/CardsPerdasConsumo'
import { CardDespesas } from '@/components/casafruti/CardDespesas'
import { CardFluxoCaixa } from '@/components/casafruti/CardFluxoCaixa'
import { CardInvestimentos } from '@/components/casafruti/CardInvestimentos'

/**
 * GESTÃO CASAFRUTI — 26-27/11/2026
 *
 * Tela 100% Sankhya nativo (TGFCAB / TGFITE / TGFCTE / TGFCUS).
 * Nenhuma tabela AD_* e nenhum vínculo com a base da Extrafruti.
 *
 * ITEM 0 DO DONO (27/11/2026):
 *   "Mover os cards 'Inventário' e os demais no rodapé para ficarem
 *    organizados juntos dos cards 'faturamento' e os demais no topo, com
 *    exibição em 5 colunas com tamanhos iguais e proporcionais, corrigindo
 *    qualquer corte de exibição dos dados."
 *
 * Como resolvi: uma única faixa de indicadores no topo. Os 5 KPIs ocupam a
 * primeira linha e os 4 cards operacionais (Inventário, Estoques, Perdas,
 * Consumo) a linha logo abaixo — todos na MESMA grade de 5 colunas, com
 * `items-stretch` e `h-full`, para as colunas ficarem alinhadas e nenhum
 * card cortar texto.
 *
 * A grade de lojas e as notas de fonte vêm depois: o topo agora é indicador.
 */
export default function GestaoCasafrutiPage() {
  // ITEM 2 DO DONO (27/11/2026): "Ao clicar no card considerar o dropdown
  // 'mês' no topo do app para filtrar período."
  //
  // O período vem do AppContext — o MESMO que o Topbar altera e que persiste
  // em localStorage por usuário. Antes a tela usava `new Date()` e ignorava o
  // dropdown; agora ela reage a ele como qualquer outra tela do portal.
  const { periodo } = useApp()
  const ano = periodo.ano
  const mes = periodo.mes

  return (
    <div className="p-4 md:p-6 space-y-4">
      {/* Cabeçalho */}
      <div>
        <h1 className="text-xl font-bold text-gray-900">Gestão Casafruti</h1>
        <p className="text-[12px] text-gray-500 mt-0.5">
          Sankhya Casafruti · cada empresa é uma loja · TGFCAB, TGFITE, TGFCTE e TGFCUS
        </p>
      </div>

      {/* Faixa de indicadores: KPIs + cards operacionais, todos no topo */}
      <DesempenhoCasafruti
        ano={ano}
        mes={mes}
        cardsExtra={
          <>
            <CardInventarioCasafruti ano={ano} mes={mes} />
            <CardEstoqueCasafruti ano={ano} mes={mes} />
            <CardPerdas ano={ano} mes={mes} />
            <CardConsumo ano={ano} mes={mes} />
            {/* ITEM 12 (29/11/2026) — card Despesas à direita do Consumo.
                Fonte TGFFIN por natureza; orçado de TGFMET (vazio hoje). */}
            <CardDespesas ano={ano} mes={mes} />
            {/* ITEM 13 (29/11/2026) — Fluxo de Caixa à direita de Despesas.
                Reproduz o SQL do ERP: receita x mercadoria x despesa por dia. */}
            <CardFluxoCaixa ano={ano} mes={mes} />
            {/* ITEM 13 (30/11/2026) — card Investimentos.
                Separa o que é compra de ativo (3.00.00) do que é despesa: no
                card Despesas, INVESTIMENTO EM ESTOQUE entra porque é um
                título a pagar — o critério do ERP manda assim. */}
            <CardInvestimentos ano={ano} mes={mes} />
          </>
        }
      />
    </div>
  )
}
