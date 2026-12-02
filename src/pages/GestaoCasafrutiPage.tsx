import { useApp } from '@/context/AppContext'
import { DesempenhoCasafruti } from '@/components/casafruti/DesempenhoCasafruti'
import { CardInventarioCasafruti } from '@/components/casafruti/CardInventario'
import { CardEstoqueCasafruti } from '@/components/casafruti/CardEstoque'
import { CardPerdas, CardConsumo } from '@/components/casafruti/CardsPerdasConsumo'
import { CardDespesas } from '@/components/casafruti/CardDespesas'
import { CardFluxoCaixa } from '@/components/casafruti/CardFluxoCaixa'
import { CardInvestimentos } from '@/components/casafruti/CardInvestimentos'
import { LogoCasaFrutti } from '@/components/casafruti/LogoCasaFrutti'

/**
 * GESTÃO CASAFRUTI
 *
 * Tela 100% Sankhya nativo (TGFCAB / TGFITE / TGFCTE / TGFCUS / TGFFIN).
 * Nenhuma tabela AD_* e nenhum vínculo com a base da Extrafruti.
 *
 * GRADE ÚNICA DE 12 CARDS — 30/11/2026
 * =====================================
 * PEDIDO: "reexibir redistribuindo cards no tamanho anterior em 6 colunas e
 * 2 linhas".
 *
 * REGRESSÃO QUE ISSO CORRIGE
 * Os 7 cards operacionais eram passados como um único Fragment
 * (`cardsExtra={<><CardA/><CardB/>...</>}`) e o `DesempenhoCasafruti` tentava
 * acessá-los por índice — `cardsExtra[i]` num Fragment é sempre `undefined`.
 * Com o guarda `cardsExtra[i] ? ... : null`, todos sumiram da tela.
 *
 * AGORA: cada card é um slot nomeado (`CardPerdasSlot`, `CardDespesasSlot`,
 * ...) e todos entram na MESMA grade de 6 colunas, formando 2 linhas:
 *   linha 1: Faturamento · CMV · Cupons · Ticket · Preço · Perdas
 *   linha 2: Consumo · Inventário · Estoques · Despesas · Investimentos · Fluxo
 *
 * A ordem é do usuário: cada card pode ser arrastado, e a posição fica salva
 * em localStorage por navegador.
 */
export default function GestaoCasafrutiPage() {
  // O período vem do AppContext — o MESMO que o Topbar altera e que persiste
  // em localStorage por usuário.
  const { periodo } = useApp()
  const ano = periodo.ano
  const mes = periodo.mes

  return (
    <div className="p-4 md:p-6 space-y-4">
      {/**
       * LOGOMARCA À ESQUERDA DO TÍTULO — item d (02/12/2026)
       * A marca vem da coleção `logomarcas` (a mesma da tela Logomarcas).
       */}
      <div className="flex items-center gap-3">
        <LogoCasaFrutti tamanho={40} />
        <div>
          <h1 className="text-xl font-bold text-gray-900">Gestão Casafruti</h1>
          <p className="text-[12px] text-gray-500 mt-0.5">
            Sankhya Casafruti · cada empresa é uma loja · TGFCAB, TGFITE, TGFCTE e TGFCUS
          </p>
        </div>
      </div>

      <DesempenhoCasafruti
        ano={ano}
        mes={mes}
        CardPerdasSlot={CardPerdas}
        CardConsumoSlot={CardConsumo}
        CardInventarioSlot={CardInventarioCasafruti}
        CardEstoqueSlot={CardEstoqueCasafruti}
        CardDespesasSlot={CardDespesas}
        CardInvestimentosSlot={CardInvestimentos}
        CardFluxoSlot={CardFluxoCaixa}
      />
    </div>
  )
}
