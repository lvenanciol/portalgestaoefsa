import DesempenhoPage from '@/pages/DesempenhoPage'

/**
 * GESTÃO CASAFRUTI — 26/11/2026
 *
 * Pedido do dono: "Copiar a tela 'Desempenho por unidade' dentro da seção
 * 'Gestão' para nova tela chamada 'Gestão Casafruti'. A nova tela deverá
 * utilizar a integração Sankhya Casafruti para alimentar e buscar os dados."
 *
 * DECISÃO DE ARQUITETURA: não copiei as ~5.000 linhas da página.
 *
 * Duas telas com o mesmo código divergem na primeira correção — a correção
 * entra numa e a outra fica para trás, e ninguém percebe até um número
 * aparecer diferente. Em vez disso, a MESMA página recebe `empresaFixa`
 * e propaga para as rotas do backend, que repassam ao proxy Sankhya.
 *
 * Resultado: layout, filtros, gráficos, composição da quebra e parecer são
 * idênticos por construção. A ÚNICA diferença é a origem do dado — que é
 * exatamente o que o dono pediu.
 *
 * Se um dia as duas telas precisarem divergir de verdade, aí sim se separa.
 */
export default function GestaoCasafrutiPage() {
  return <DesempenhoPage empresaFixa="casafruti" />
}
