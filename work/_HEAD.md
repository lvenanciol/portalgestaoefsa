// ============================================================================
// CASAFRUTI — ESTOQUES (D176: gestão de estoque por produto)
// GET /backend/v1/casafruti/estoques?ano=2026&mes=11
// GET /backend/v1/casafruti/estoques?empresa=11&cobertura=999&vendas_ini=..&vendas_fim=..&compras_ini=..&compras_fim=..
//
// CRITÉRIOS DEFINIDOS PELO DONO (27/11/2026)
// · No banco Casafruti cada EMPRESA (CODEMP) é uma loja.
// · O período de inventário é o ÚLTIMO inventário existente de cada loja.
// · Vendas e compras: padrão dos últimos 30 dias, PRÉ-PREENCHIDO e editável.
// · (:P_COBERTURA é de PREENCHIMENTO OBRIGATÓRIO — a tela pede antes.)
// · Excluir SOMENTE as ADM's; CD's participam.
//
// CUSTO: sempre CFSA_GET_CUS_MED_SEM_ICMS (regra do dono, 29/11/2026).
//
// TOTAL x LISTA (05/12/2026)
// O gateway corta a resposta em 5.000 linhas. A loja tem até 8.500 itens, então
// SOMAR A LISTA subestima o estoque. O total agora vem de uma consulta
// agregada no Oracle (`SUM(SALDO*CUSTO)`), que é uma linha e nunca é cortada.
// A lista continua sendo devolvida inteira porque os níveis 3 e 4 agregam em
// memória por grupo/subgrupo e precisam dela.
// ============================================================================

// @@CORPO_ORIGINAL@@
