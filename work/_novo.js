// ============================================================================
// CASAFRUTI — ESTOQUES (D176: gestão de estoque por produto) + CARGA + CRON
// ============================================================================
// Rotas deste arquivo:
//   GET /backend/v1/casafruti/estoque-carga  → grava o saldo por produto
//   GET /backend/v1/casafruti/estoques       → card (sem `empresa`) e DETALHE
//                                              por loja (com `empresa`), que é
//                                              o que alimenta os níveis 2, 3 e 4.
//   cron casafruti_estoque_mensal            → automatiza a carga
//
// CRITÉRIOS DEFINIDOS PELO DONO (27/11/2026)
//  · No banco Casafruti cada EMPRESA (CODEMP) é uma loja.
//  · O período de inventário é o ÚLTIMO inventário existente de cada loja.
//  · Vendas e compras: padrão dos últimos 30 dias, PRÉ-PREENCHIDO e editável.
//  · Excluir SOMENTE as ADM's; CD's participam.
//
// CUSTO: sempre CFSA_GET_CUS_MED_SEM_ICMS (regra do dono, 29/11/2026).
//
// REGRA DE DATA (07/12/2026): para inventário e para o card Estoque (quando
// "saldo atual" está DESMARCADO), usar a ÚLTIMA contagem disponível de cada
// loja até o mês.
// ============================================================================

// @@RESTORE_BODY@@
