/// <reference path="../pb_data/types.d.ts" />
/**
 * ⛔ ARQUIVO DESATIVADO — 07/12/2026 — NÃO REATIVAR SEM LER ISTO
 * =============================================================
 * Este hook existia para aquecer um cache de CMV chamando
 * `CFSA_GET_CUSTO_MEDIO_GER` — a função de custo **COM ICMS**, proibida pela
 * regra do dono (todo custo da Gestão Casafruti vem de `casafruti_custo`,
 * cuja origem é `CFSA_GET_CUS_MED_SEM_ICMS`).
 *
 * Além da fonte errada, ele gravava na chave de cache
 * `casafruti_cmv_<ano>_<mes>_<codemp>` — que NINGUÉM lê desde 02/12, quando o
 * hook de desempenho passou a ler a tabela `casafruti_cmv_grupo`. Auditei:
 * 34 registros nessa chave, zero leituras no código.
 *
 * Ou seja: custo de ERP diário, fonte proibida e resultado descartado.
 *
 * A rota foi removida. O custo do CMV é alimentado corretamente por
 * `grupos-arvore?cmv=carga`, que grava `casafruti_cmv_grupo` com
 * `fonte = 'CUSSEMICM (casafruti_custo)'`.
 *
 * Se precisar aquecer algo no futuro, use `CFSA_GET_CUS_MED_SEM_ICMS` e grave
 * em `casafruti_cmv_grupo` — nunca em `sankhya_cache`.
 */

// Nenhuma rota registrada. Nenhum cron registrado.
