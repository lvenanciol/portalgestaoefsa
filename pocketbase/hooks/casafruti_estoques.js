// CASAFRUTI — ESTOQUES: CARGA + ESTOQUES (card/detalhe) + RESUMO + CRON
//
// Rotas:
//   GET /backend/v1/casafruti/estoque-carga   -> grava o saldo por produto
//   GET /backend/v1/casafruti/estoques        -> sem `empresa`: CARD (totais
//                                                por loja). Com `empresa`:
//                                                DETALHE da loja (níveis 2/3/4).
//   GET /backend/v1/casafruti/estoque-resumo  -> uma linha por loja/período
//   cron casafruti_estoque_mensal             -> automatiza a carga
//
// REGRAS DO DONO
//  · Custo SEMPRE de `casafruti_custo` (origem CFSA_GET_CUS_MED_SEM_ICMS).
//    Nunca `AVG(CUSMED)` de TGFCUS — é média de lotes, não custo médio.
//  · Inventário usa a ÚLTIMA contagem de cada loja até o mês.
//  · Cada EMPRESA (CODEMP) é uma loja; excluir só as ADM's, CD participa.
//  · Nunca esconder dado real: produto sem custo entra com 0 e é sinalizado.
//
// RECONSTRUÇÃO DE 08/12/2026
// Uma reescrita anterior apagou a rota de DETALHE e o nível 2 do card Estoque
// passou a abrir vazio (0 grupos, R$ 0,00) — exatamente o defeito reportado.
// Como o PocketBase recusa duas rotas GET iguais no mesmo arquivo, CARD e
// DETALHE agora convivem no mesmo handler, separados por `empresa`.
// NENHUMA declaração de topo: o JSVM executa callbacks em pool separado e não
// enxerga funções/vars de topo.

// @@PARTES@@
