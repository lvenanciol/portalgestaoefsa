import React, { useEffect, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import {
  LayoutDashboard,
  Briefcase,
  BarChart3,
  LineChart,
  FileText,
  CalendarDays,
  FolderKanban,
  Users,
  Mail,
  FileCheck2,
  ChartColumnBig,
  Sparkles,
  ListTree,
  ShieldCheck,
  Settings,
  LogOut,
  X,
  Leaf,
  ChevronDown,
  Home,
  LayoutGrid,
  ChevronRight,
  Plug,
  Database,
  MessageCircle,
  // 18/11/2026 — ícones da seção PLANO ESTRATÉGICO (/pen)
  Compass,
  Navigation,
  Stethoscope,
  GitBranch,
  Target,
  ListChecks,
  TrendingUp,
  ImageIcon,
  Building2,
} from 'lucide-react'
import { useApp } from '@/context/AppContext'
import { useAuth } from '@/hooks/use-auth'
import { carregarPermissoes, menuVisivel, Permissoes } from '@/services/permissoes-service'
// Versão real do app — item j (13/11/2026).
//
// ANTES: este valor era um literal fixo ('0.0.188'). O Skip incrementa a
// versão a cada apply_changes, então a sidebar ficava congelada num número
// antigo (mostrava 0.0.188 enquanto o app estava na 0.0.387).
//
// AGORA: lido do ambiente de build (VITE_APP_VERSION). O projeto não tem
// resolveJsonModule, então o import de package.json não compila — a injeção
// pelo ambiente é a via segura e mantém uma fonte só (o package.json, que o
// Skip incrementa). Sem valor disponível, mostramos '—' em vez de um número
// desatualizado: nunca exibir versão errada.
// A versão vem do package.json — arquivo que o Skip incrementa a cada
// apply_changes. O Vite resolve o import de JSON em build (esbuild), então
// não existe valor duplicado para sair de sincronia com o app publicado.
import { APP_VERSION } from '@/lib/app-version'
const pkgVersion = APP_VERSION
import pb from '@/lib/pocketbase/client'
import { useRealtime } from '@/hooks/use-realtime'
import { idiomaSalvo, traduzir } from '@/lib/i18n'
import { cn } from '@/lib/utils'

// ============================================================================
// ÁRVORE NA SIDEBAR — 26/11/2026 (mesmo conceito do painel admin do Foldbox)
//
// O dono pediu dois comportamentos:
//   1) seções expandem/recolhem as telas (árvore, não lista corrida);
//   2) os itens "Início" e "Central de Controle" no topo, fixos.
//
// `filhos` permite níveis abaixo de um item (usado pelo Plano Estratégico e
// pelos grupos de Integrações). Seção fechada esconde as telas; o estado de
// cada seção é lembrado por usuário no localStorage, para a sidebar abrir do
// mesmo jeito em que foi deixada.
// ============================================================================
interface NavItem {
  label: string
  rota: string
  icon: React.ComponentType<{ className?: string }>
  active?: boolean
  filhos?: { label: string; rota: string }[]
}

interface NavSection {
  title: string
  items: NavItem[]
}

// 15/11/2026 — NOMENCLATURA OFICIAL DAS ROTAS.
// O rótulo da sidebar vem da coleção `menus`, mas essa coleção tem
// updateRule = null (não aceita alteração pela API), então as migrações que
// tentaram renomear "Tarefas & Agenda" registraram como applied sem mudar o
// dado. Aqui a tela aplica o nome oficial por rota: o menu mostra sempre o
// texto correto, sem depender do que está gravado.
// REMOVIDO 28/11/2026 — `ROTULOS_POR_ROTA` sobrescrevia o nome que o dono
// define na Árvore de Menus. A sidebar agora usa `m.titulo` direto do banco.
// (A migração que tentava renomear não pegava porque `menus.updateRule = null`;
// a solução definitiva é a árvore mandar no rótulo, que é o que passou a valer.)

// ============================================================================
// ITENS FIXOS DO TOPO — 26/11/2026
//
// Pedido do dono: "crie como item da sidebar, igual à sidebar do painel admin
// do Foldbox, um item 'Início' e 'Central de Controle' com o mesmo conceito".
//
// Ficam ACIMA das seções, sempre visíveis, sem grupo e sem poder recolher:
// Início é a porta de entrada; Central de Controle concentra a operação do
// dia (o que exige ação agora). Nenhum dos dois depende da árvore de menus
// do banco — são pontos de navegação permanentes.
// ============================================================================
const ITENS_FIXOS: NavItem[] = [
  { label: 'Início', rota: '/inicio', icon: Home },
  { label: 'Central de Controle', rota: '/central-controle', icon: LayoutGrid },
]

// SPEC mockup: menu seccionado completo — rota casa com MENU_MODULOS
const navSections: NavSection[] = [
  {
    // 18/11/2026 — PLANO ESTRATÉGICO entra no TOPO: é a seção de direção do
    // grupo, não uma tela operacional. Fica no fallback estático para a
    // sidebar nunca depender só do banco.
    title: 'PLANO ESTRATÉGICO',
    items: [
      { label: 'Cockpit', rota: '/pen', icon: Compass },
      { label: 'Norte', rota: '/pen/norte', icon: Navigation },
      { label: 'Diagnóstico', rota: '/pen/diagnostico', icon: Stethoscope },
      { label: 'Ishikawa', rota: '/pen/ishikawa', icon: GitBranch },
      { label: 'BSC', rota: '/pen/bsc', icon: Target },
      { label: '5W2H', rota: '/pen/5w2h', icon: ListChecks },
      { label: 'Acompanhamento', rota: '/pen/acompanhamento', icon: TrendingUp },
      { label: 'Governança', rota: '/pen/governanca', icon: ShieldCheck },
    ],
  },
  {
    title: 'GESTÃO',
    items: [
      // 28/11/2026 — rótulos ALINHADOS à Árvore de Menus.
      // Este array é só FALLBACK para quando a coleção `menus` não responde;
      // ainda assim os nomes têm de ser os mesmos da árvore, senão a sidebar
      // mostra nomenclatura antiga justamente quando o banco falha.
      // Conferido contra a coleção em 28/11/2026:
      //   /            → Dashboard Executivo
      //   /gestao-casafruti → Casafruti Gestão
      //   /desempenho  → Extrafruti Gestão   (antes: "Desempenho por Unidade")
      //   /financeiro  → Financeiro & Contábil
      //   /indicadores → Indicadores
      //   /power-bi    → Power BI
      { label: 'Dashboard Executivo', rota: '/', icon: LayoutDashboard, active: true },
      { label: 'Casafruti Gestão', rota: '/gestao-casafruti', icon: Briefcase },
      { label: 'Financeiro & Contábil', rota: '/financeiro', icon: Briefcase },
      { label: 'Extrafruti Gestão', rota: '/desempenho', icon: BarChart3 },
      { label: 'Indicadores', rota: '/indicadores', icon: LineChart },
      { label: 'Power BI', rota: '/power-bi', icon: ChartColumnBig },
    ],
  },
  {
    title: 'OPERAÇÃO',
    items: [
      { label: 'Documentos', rota: '/documentos', icon: FileText },
      { label: 'Tarefas', rota: '/tarefas', icon: CalendarDays },
      { label: 'Projetos', rota: '/projetos', icon: FolderKanban },
      { label: 'Atas & Reuniões', rota: '/atas', icon: Users },
      { label: 'Cotações', rota: '/cotacoes', icon: FileText },
    ],
  },
  {
    title: 'RELACIONAMENTO',
    items: [
      { label: 'E-mails', rota: '/emails', icon: Mail },
      { label: 'Contratos', rota: '/contratos', icon: FileCheck2 },
      { label: 'Parceiros & Contatos', rota: '/parceiros', icon: Users },
    ],
  },
  {
    title: 'PLATAFORMA',
    items: [
      { label: 'IA Gemini Flash', rota: '/ia', icon: Sparkles },
      { label: 'Árvore de Menus', rota: '/menus', icon: ListTree },
      { label: 'Controle de Acessos', rota: '/acessos', icon: ShieldCheck },
      { label: 'Configurações', rota: '/configuracoes', icon: Settings },
      { label: 'Logomarcas', rota: '/logomarcas', icon: ImageIcon },
    ],
  },
  {
    title: 'INTEGRAÇÕES',
    items: [
      { label: 'Status Integrações', rota: '/integracoes', icon: Plug },
      { label: 'Sankhya', rota: '/integracoes/sankhya', icon: Database },
      { label: 'WhatsApp', rota: '/integracoes/whatsapp', icon: MessageCircle },
      { label: 'E-mail', rota: '/integracoes/email', icon: Mail },
    ],
  },
]

export function SidebarContent({ onItemClick }: { onItemClick?: () => void }) {
  const { user, signOut } = useAuth()
  const { selectedCompany, setSelectedCompany, empresas } = useApp()
  const navigate = useNavigate()
  const location = useLocation()
  // 11/11/2026: 'null' = ainda carregando, 'false' = carregou sem permissões.
  // Era 'null' como "carregado e vazio" — com permissoes=null o menuVisivel
  // devolvia false para tudo e a sidebar piscava vazia antes de encher; pior,
  // qualquer caminho que tratasse null como "sem restrição" mostrava tudo.
  const [permissoes, setPermissoes] = useState<Permissoes | null | false>(null)
  const [menusDb, setMenusDb] = useState<any[] | null>(null)
  const [idiomaTick, setIdiomaTick] = useState(0)
  const [seletorEmpresas, setSeletorEmpresas] = useState(false)

  // -------------------------------------------------------------------------
  // ESTADO DA ÁRVORE — 26/11/2026
  //
  // Cada seção abre e fecha; o que está aberto fica guardado por usuário, para
  // a sidebar voltar como foi deixada (mesmo conceito do painel admin do
  // Foldbox). Chave separada das do painel admin de propósito: são apps
  // diferentes e não devem compartilhar estado.
  // -------------------------------------------------------------------------
  const CHAVE_SECOES = 'pge_nav_secoes'
  const [secoesAbertas, setSecoesAbertas] = useState<Record<string, boolean>>(() => {
    try {
      const salvo = localStorage.getItem(CHAVE_SECOES)
      return salvo ? JSON.parse(salvo) : {}
    } catch {
      return {}
    }
  })
  const gravarSecoes = (nv: Record<string, boolean>) => {
    setSecoesAbertas(nv)
    try {
      localStorage.setItem(CHAVE_SECOES, JSON.stringify(nv))
    } catch {
      /* bloqueado: a árvore funciona, só não memoriza */
    }
  }
  // Seção sem preferência gravada nasce ABERTA — o dono precisa ver as telas.
  const secaoAberta = (titulo: string) => secoesAbertas[titulo] !== false
  // T4d (21/10): logos REAIS da coleção logomarcas (upload na tela Logomarcas)
  const [logos, setLogos] = useState<any[]>([])

  const carregarLogos = async () => {
    try {
      const r = await pb.collection('logomarcas').getFullList()
      setLogos(r as any[])
    } catch (_e) {
      setLogos([])
    }
  }

  useEffect(() => {
    let vivo = true
    setPermissoes(null) // troca de usuário: volta a carregar sem herdar estado
    carregarPermissoes().then((p) => {
      if (vivo) setPermissoes(p || false)
    })
    carregarLogos()
    return () => {
      vivo = false
    }
  }, [user])

  // T4d-2 (21/10): upload na tela Logomarcas reflete na sidebar NA HORA (realtime)
  useRealtime('logomarcas', () => {
    carregarLogos()
  })

  // i18n: re-renderiza quando o idioma muda (evento global disparado pelas Configurações)
  useEffect(() => {
    const h = () => setIdiomaTick((t) => t + 1)
    window.addEventListener('pge_idioma_change', h)
    return () => window.removeEventListener('pge_idioma_change', h)
  }, [])

  // Fase 10 — sidebar DINÂMICA: lê a árvore de menus do banco (CRUD reflete
  // em tempo real via realtime) e mescla com o fallback estático por rota.
  // ==================================================================
  // BUG CORRIGIDO 28/11/2026 — A SIDEBAR NUNCA LIA A ÁRVORE
  //
  // O dono: "Sidebar deve exibir exatamente os nomes de telas e seções da
  // árvore de menus" — e a sidebar seguia mostrando `navSections`, a lista
  // fixa do código.
  //
  // CAUSA: `carregarMenus` rodava UMA VEZ no mount. Nesse instante o token de
  // autenticação ainda não estava no SDK, a chamada falhava, o `catch` fazia
  // `setMenusDb(null)` — e nunca mais tentava. O `secoesDinamicas` então caía
  // no fallback estático para sempre, e a árvore (que TEM os nomes certos no
  // banco: "Extrafruti Gestão", "Casafruti Gestão") era ignorada.
  //
  // Medido: a coleção responde 33 registros para o usuário logado; o problema
  // era só o momento da chamada.
  //
  // CORREÇÃO: insiste com novas tentativas até conseguir, e recarrega quando
  // as permissões chegam (sinal de que o login terminou).
  // ==================================================================
  const carregarMenus = async (tentativa = 0) => {
    try {
      const r = await pb.collection('menus').getFullList({ sort: 'secao,ordem' })
      if (r && r.length) {
        setMenusDb(r as any[])
        return
      }
      setMenusDb(r as any[])
    } catch (_) {
      // ainda sem sessão: tenta de novo com espera crescente (até ~6 s)
      if (tentativa < 5) {
        setTimeout(
          () => {
            void carregarMenus(tentativa + 1)
          },
          400 + tentativa * 700,
        )
      } else {
        setMenusDb(null)
      }
    }
  }

  useEffect(() => {
    void carregarMenus()
  }, [])

  // quando o login conclui (permissoes sai de null), garante a árvore
  useEffect(() => {
    if (permissoes !== null && (!menusDb || menusDb.length === 0)) {
      void carregarMenus()
    }
  }, [permissoes])

  useRealtime('menus', () => {
    carregarMenus()
  })

  // seções: do banco (se houver) mescladas com o estático (ícone/rota)
  const secoesDinamicas: NavSection[] = (() => {
    if (!menusDb || menusDb.length === 0) return navSections
    const ICONES: Record<string, React.ComponentType<{ className?: string }>> = {
      dashboard: LayoutDashboard,
      briefcase: Briefcase,
      'bar-chart': BarChart3,
      'line-chart': LineChart,
      'file-text': FileText,
      calendar: CalendarDays,
      folder: FolderKanban,
      users: Users,
      mail: Mail,
      'file-check': FileCheck2,
      chart: ChartColumnBig,
      sparkles: Sparkles,
      'list-tree': ListTree,
      shield: ShieldCheck,
      settings: Settings,
      plug: Plug,
      database: Database,
      message: MessageCircle,
      // 18/11/2026 — ícones da seção PLANO ESTRATÉGICO
      navigation: Navigation,
      search: Stethoscope,
      'git-branch': GitBranch,
      target: Target,
      'list-check': ListChecks,
      'trending-up': TrendingUp,
      // 25/12/2026 — seção CADASTROS (tela Cadastro Lojas)
      building: Building2,
    }
    // LL5 entra na frente: são assuntos pessoais do titular, separados do
    // corporativo por decisão de produto (briefing da seção).
    // 18/11/2026 — PLANO ESTRATÉGICO antes de tudo: é a direção do grupo.
    const ordemSecoes = [
      /**
       * CADASTROS — 25/12/2026, item (a) do dono: "Crie seção 'CADASTROS'
       * acima da seção 'gestão'".
       *
       * É a PRIMEIRA porque cadastro é a base: nome de loja, bandeira e tipo
       * (NSS/SSS) definem o que todas as outras telas mostram. Vem antes até
       * do PLANO ESTRATÉGICO porque este é o dado de referência do grupo.
       */
      'CADASTROS',
      'PLANO ESTRATÉGICO',
      'LL5',
      'GESTÃO',
      'OPERAÇÃO',
      'RELACIONAMENTO',
      'PLATAFORMA',
      'INTEGRAÇÕES',
    ]

    // ------------------------------------------------------------------
    // 18/11/2026 — FUSÃO banco + estático POR SEÇÃO.
    //
    // ANTES: `return out.length ? out : navSections` — ou vinha TUDO do
    // banco, ou tudo do estático. Se a coleção `menus` tinha registros mas
    // faltava uma seção (ex.: PLANO ESTRATÉGICO, recém-criada), essa seção
    // simplesmente não aparecia, mesmo estando no fallback.
    //
    // AGORA: cada seção usa o banco quando ele tem itens; quando não tem, cai
    // na definição estática daquela seção. Também são acrescentadas as rotas
    // do estático que o banco não cobre — assim uma tela nova no código nunca
    // fica invisível só porque alguém esqueceu de criar a linha em `menus`.
    // ------------------------------------------------------------------
    // ==================================================================
    // BUG CORRIGIDO 26/11/2026 — SEÇÃO NOVA NÃO APARECIA
    //
    // "As alterações/edições realizadas na árvore de menus não estão sendo
    //  aplicadas na sidebar à direita da tela" (dono).
    //
    // CAUSA: `ordemSecoes` era uma lista FIXA de 7 nomes. O laço percorria
    // SOMENTE essas seções — então uma seção criada na Árvore de Menus (ex.:
    // "GESTÃO CASAFRUTI") nunca entrava na sidebar, por mais que estivesse
    // gravada no banco. O que não estava na lista era simplesmente ignorado.
    //
    // CORREÇÃO: depois de montar as seções conhecidas na ordem oficial,
    // acrescento as seções que existem no BANCO e não estão na lista. Assim
    // a árvore volta a mandar no menu, como o dono espera.
    // ==================================================================
    const out: NavSection[] = []
    for (const sec of ordemSecoes) {
      const doBanco = (menusDb || [])
        .filter((m) => m.secao === sec && m.ativo)
        .sort((a, b) => (a.ordem || 99) - (b.ordem || 99))
        .map((m) => ({
          // 15/11/2026 — RÓTULOS NORMALIZADOS.
          // O label vem da coleção `menus`, e as migrações que tentaram
          // renomear não pegaram (a coleção não aceita update pela API:
          // updateRule = null). Em vez de depender do dado gravado, a tela
          // aplica a nomenclatura oficial por ROTA. Assim o menu sempre
          // mostra o nome correto, sem depender de migração ou do CRUD.
          // O nome vem EXCLUSIVAMENTE da árvore. Antes havia
          // `ROTULOS_POR_ROTA[...] || m.titulo`, que sobrescrevia o nome
          // definido pelo dono no CRUD (ex.: "Extrafruti Gestão" virava
          // "Desempenho por Unidade"). Removido em 28/11/2026.
          label: m.titulo || '(sem nome)',
          rota: m.rota || '',
          icon: ICONES[m.icone] || FolderKanban,
        }))
        .filter((i) => i.rota)

      // ------------------------------------------------------------------
      // ÁRVORE DE MENUS É A FONTE ÚNICA (correção 28/11/2026)
      //
      // PEDIDO DO DONO: "Sidebar deve exibir EXATAMENTE os nomes de telas e
      // seções da árvore de menus."
      //
      // ANTES: `navSections` (a lista fixa do código) era mesclada à árvore,
      // e tudo que existia só no código entrava na sidebar. Isso produzia dois
      // defeitos visíveis:
      //   · itens INEXISTENTES na árvore apareciam ("Logomarcas", "E-mail"
      //     na seção INTEGRAÇÕES) — o print do dono mostra exatamente isso;
      //   · um item da árvore com nome próprio era sobrescrito pelo rótulo do
      //     código na mesma rota ("Extrafruti Gestão" virava "Desempenho por
      //     Unidade").
      //
      // AGORA: se a coleção `menus` tem registros, ela manda sozinha — nome,
      // ordem, seção e visibilidade (`ativo`). O código serve apenas para
      // resolver o ÍCONE (que não é dado de negócio) e como fallback quando a
      // coleção está vazia ou indisponível.
      //
      // Consequência aceita: uma tela nova no código só aparece depois de
      // criada na Árvore de Menus. É o comportamento que o dono pediu.
      // ------------------------------------------------------------------
      const sinais = navSections.find((s) => s.title === sec)?.items || []
      const porRota = new Map(sinais.map((i) => [i.rota, i]))

      if (!doBanco.length) {
        // Seção existe na árvore mas sem itens ativos: NÃO inventa nada.
        // Só cai no estático quando a seção inteira está ausente do banco.
        const temNoBanco = (menusDb || []).some((m) => m.secao === sec)
        if (!temNoBanco && sinais.length) out.push({ title: sec, items: sinais })
        continue
      }

      out.push({ title: sec, items: doBanco })
    }

    // ------------------------------------------------------------------
    // SEÇÕES CRIADAS NA ÁRVORE DE MENUS (26/11/2026)
    // Tudo que existe no banco e não está em `ordemSecoes` entra no fim,
    // na ordem em que a própria árvore define. Sem isso, criar/renomear
    // seção no CRUD não mudava nada na sidebar.
    // ------------------------------------------------------------------
    const jaIncluidas = new Set(out.map((s) => s.title))
    const outras: string[] = []
    for (const m of menusDb || []) {
      const sec = String(m.secao || '').trim()
      if (!sec || jaIncluidas.has(sec) || outras.indexOf(sec) >= 0) continue
      outras.push(sec)
    }
    for (const sec of outras) {
      const itens = (menusDb || [])
        .filter((m) => m.secao === sec && m.ativo)
        .sort((a, b) => (a.ordem || 99) - (b.ordem || 99))
        .map((m) => ({
          label: m.titulo || '(sem nome)',
          rota: m.rota || '',
          icon: ICONES[m.icone] || FolderKanban,
        }))
        .filter((i) => i.rota)
      if (itens.length) out.push({ title: sec, items: itens })
    }

    return out.length ? out : navSections
  })()

  return (
    <div className="flex flex-col h-full text-white">
      {/* Brand block: logo CLICÁVEL — abre seletor de empresas (T1) */}
      <div className="p-5 pb-3 relative">
        <button
          type="button"
          onClick={() => setSeletorEmpresas((o) => !o)}
          className="w-full flex items-center gap-2.5 rounded-lg hover:bg-white/10 transition-colors p-1.5 -m-1.5 focus:outline-none"
          title="Trocar empresa"
        >
          {/* SDB-a (22/10): fundo BRANCO sólido no quadrado da logo — contraste
              com logos escuras no fundo verde da sidebar */}
          <div className="h-9 w-9 rounded-lg bg-white border border-white/60 flex items-center justify-center shadow-sm overflow-hidden">
            {(() => {
              const emp = empresas.find((e) => e.id === selectedCompany)
              // SDB-a (22/10): match por nome de empresa CASE-INSENSITIVE — o banco grava
              // "FoldBox"/"Casafruti" e a comparação exata escondia a logo (fallback errado).
              // Prioridade: logo (imagem) → emblema (imagem) → sigla/cor → Leaf.
              // PDF NÃO renderiza como <img> de 32px — pula direto pro emblema/sigla.
              const norm = (s: any) =>
                String(s || '')
                  .trim()
                  .toLowerCase()
              const logoRec = emp ? logos.find((l) => norm(l.empresa) === norm(emp.nome)) : null
              const urlImagem = (rec: any, campo: string) => {
                if (!rec || !rec[campo]) return ''
                const u = pb.files.getURL(rec, rec[campo])
                const ext = String(rec[campo]).split('?')[0].split('.').pop()?.toLowerCase() || ''
                const ehImagem = ['png', 'jpg', 'jpeg', 'svg', 'webp'].includes(ext)
                return ehImagem ? u : ''
              }
              const urlLogo = urlImagem(logoRec, 'logo')
              const urlEmb = urlImagem(logoRec, 'emblema')
              const logoFallback = (() => {
                const logoEx = logos.find((l) => norm(l.empresa) === 'extrafruti')
                return urlImagem(logoEx, 'logo')
              })()
              // Logo primeiro: emblema pode ter sido gerado cortado (bug Extrafruti);
              // ambos usam object-contain então nada corta na exibição.
              if (urlLogo) {
                return (
                  <img
                    src={urlLogo}
                    alt={emp?.nome || 'logo'}
                    className="h-full w-full object-contain p-1"
                  />
                )
              }
              if (urlEmb) {
                return (
                  <img
                    src={urlEmb}
                    alt={emp?.nome || 'ícone'}
                    className="h-full w-full object-contain p-1"
                  />
                )
              }
              if (emp) {
                return (
                  <span
                    className="h-full w-full flex items-center justify-center font-bold text-[11px]"
                    style={{ backgroundColor: logoRec?.cor || emp.cor }}
                  >
                    {logoRec?.sigla || emp.nome.slice(0, 2).toUpperCase()}
                  </span>
                )
              }
              if (logoFallback) {
                return (
                  <img
                    src={logoFallback}
                    alt="Extrafruti"
                    className="h-full w-full object-contain p-1"
                  />
                )
              }
              return <Leaf className="h-5 w-5" />
            })()}
          </div>
          <div className="flex flex-col min-w-0 text-left">
            <span className="font-bold text-[15px] leading-tight tracking-tight text-white truncate">
              {(() => {
                const emp = empresas.find((e) => e.id === selectedCompany)
                return emp ? emp.nome : 'extrafruti'
              })()}
            </span>
            <span className="text-[11px] font-medium text-emerald-100/80 tracking-tight truncate">
              Portal de Gestão Executivo
            </span>
          </div>
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 ml-auto text-emerald-100/60 transition-transform',
              seletorEmpresas && 'rotate-180',
            )}
          />
        </button>

        {/* Seletor de empresas (popover ancorado ao bloco de marca) */}
        {seletorEmpresas && (
          <div className="absolute left-5 right-5 top-[76px] z-50 bg-white rounded-xl shadow-2xl border border-gray-200 p-1.5">
            <div className="px-2 py-1 text-[10px] font-semibold text-gray-400 uppercase tracking-wider">
              Empresas do Grupo
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedCompany('')
                setSeletorEmpresas(false)
                if (onItemClick) onItemClick()
              }}
              className={cn(
                'w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg cursor-pointer text-[13px] font-medium transition-colors',
                !selectedCompany
                  ? 'bg-emerald-50 text-[#1B5E20]'
                  : 'text-gray-700 hover:bg-gray-100',
              )}
            >
              <span className="h-2.5 w-2.5 rounded-full bg-gray-300 shrink-0" />
              Consolidado (todas)
            </button>
            {empresas.map((e) => (
              <button
                key={e.id}
                type="button"
                onClick={() => {
                  setSelectedCompany(e.id)
                  setSeletorEmpresas(false)
                  if (onItemClick) onItemClick()
                }}
                className={cn(
                  'w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg cursor-pointer text-[13px] font-medium transition-colors',
                  selectedCompany === e.id
                    ? 'bg-emerald-50 text-[#1B5E20]'
                    : 'text-gray-700 hover:bg-gray-100',
                )}
              >
                {/*
                  ITEM 7c (30/11/2026): "ao listar as empresas do grupo no
                  dropdown da sidebar, as opções devem listar o EMBLEMA das
                  empresas ao invés do nome".

                  O emblema é a inicial da empresa num quadrado na cor dela —
                  mesma linguagem visual do logo da sidebar. O nome fica no
                  `title`, para não perder a identificação no hover.
                */}
                {/*
                  EMBLEMA REAL — item 1 da sidebar, 01/12/2026
                  ============================================
                  O dono: "as opções devem listar o ÍCONE/EMBLEMA das empresas
                  do grupo existente na tela 'logomarcas' ao invés de sigla/nome".
  
                  A coleção `logomarcas` guarda DOIS arquivos por empresa:
                    · `logo`    → logomarca completa (corpo de e-mail, PDF)
                    · `emblema` → ícone reduzido, para espaços pequenos
  
                  Aqui uso o `emblema`, que é o que a tela de logomarcas mostra
                  nesse tamanho. Se a empresa não tiver emblema cadastrado,
                  cai na inicial colorida — nunca num espaço vazio.
                */}
                {e.emblemaUrl ? (
                  <img
                    src={e.emblemaUrl}
                    alt={e.nome}
                    title={e.nome}
                    className="h-6 w-6 rounded-md shrink-0 object-contain bg-white"
                  />
                ) : (
                  <span
                    className="h-6 w-6 rounded-md shrink-0 inline-flex items-center justify-center text-[10px] font-bold text-white"
                    style={{ backgroundColor: e.cor }}
                    title={e.nome}
                  >
                    {(e.nome || '?').trim().charAt(0).toUpperCase()}
                  </span>
                )}
                <span className="truncate" title={e.nome}>
                  {e.nome}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Versão do build — lida do ambiente, nunca hardcoded */}
        <div className="mt-3 flex items-center justify-between pt-2 border-t border-white/10">
          <span
            className="text-[10px] font-semibold tracking-wider text-emerald-100/60 uppercase"
            title={pkgVersion ? `Build ${pkgVersion}` : 'Versão não informada pelo build'}
          >
            {pkgVersion ? 'v' + pkgVersion : '—'}
          </span>
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-300" />
        </div>
      </div>

      {/* Navegação — item SEM permissão fica OCULTO (Fase 3) */}
      <nav className="flex-1 px-3 py-2 space-y-4 overflow-y-auto scrollbar-none">
        {/* 11/11/2026: enquanto as permissões não chegam, nada é renderizado —
            antes o primeiro paint exibia o menu completo (fail-open) e o
            print do mobile mostrava telas não concedidas ao grupo. */}
        {permissoes === null && (
          <div className="px-3 py-4 text-[11px] font-medium text-emerald-100/50">
            Carregando permissões…
          </div>
        )}
        {/* ============================================================
            ITENS FIXOS DO TOPO — Início e Central de Controle.
            Ficam fora das seções e não recolhem: são pontos permanentes
            de navegação (pedido do dono, 26/11/2026).
            ============================================================ */}
        {permissoes !== null && (
          <div
            className="space-y-0.5 pb-1"
            style={{ borderBottom: '1px solid rgba(255,255,255,0.10)' }}
          >
            {ITENS_FIXOS.filter((item) =>
              menuVisivel(permissoes === false ? null : permissoes, item.rota),
            ).map((item) => {
              const Icon = item.icon
              const isActive = location.pathname === item.rota
              return (
                <button
                  key={item.rota}
                  type="button"
                  onClick={() => {
                    navigate(item.rota)
                    if (onItemClick) onItemClick()
                  }}
                  className={cn(
                    'group relative flex items-center w-full h-[36px] px-3 gap-3 rounded-lg text-[13.5px] font-medium transition-all duration-150 text-left',
                    isActive
                      ? 'bg-white/15 text-white shadow-sm'
                      : 'text-emerald-50/80 hover:text-white hover:bg-white/5',
                  )}
                >
                  {isActive && (
                    <span className="absolute left-0 top-1.5 bottom-1.5 w-1 bg-emerald-300 rounded-r" />
                  )}
                  <Icon
                    className={cn(
                      'h-4 w-4 shrink-0',
                      isActive ? 'text-emerald-300' : 'text-emerald-100/70 group-hover:text-white',
                    )}
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              )
            })}
          </div>
        )}
        {permissoes !== null &&
          secoesDinamicas.map((section) => {
            /**
             * ITEM 7b DA SIDEBAR — filtro por empresa (30/11/2026)
             *
             * "marcar em quais empresas a tela/seção deve ser exibida ao
             *  selecionar a empresa do grupo no dropdown da sidebar"
             *
             * REGRA (segura por padrão):
             *   · item sem `empresas` ou com lista vazia → aparece em TODAS
             *   · item com lista → aparece só se a empresa selecionada está nela
             *   · nenhuma empresa selecionada (Consolidado) → mostra tudo,
             *     porque esconder um menu no consolidado surpreenderia
             */
            const visiveis = section.items.filter((item) => {
              /**
               * ORDEM DE PRECEDÊNCIA — regra do dono, 30/11/2026
               * ==================================================
               * "A permissão de um usuário é PRIORITARIAMENTE definida no grupo
               *  de permissão que ele faz parte e, se ele possui permissão para
               *  acessar mais de uma empresa, a exibição das telas por empresa
               *  pode ser filtrada ao selecionar uma empresa no dropdown."
               *
               * 1) PERMISSÃO DO GRUPO — se o grupo não tem a tela, ela não
               *    aparece, ponto. O filtro de empresa NUNCA concede acesso.
               * 2) FILTRO DE EMPRESA — só DEPOIS, e só restringe mais.
               *
               * Ou seja: empresa é um recorte, não uma autorização. Marcar uma
               * empresa numa tela que o grupo não pode ver não a libera.
               */
              if (!menuVisivel(permissoes === false ? null : permissoes, item.rota)) return false
              if (!selectedCompany) return true
              const reg = (menusDb || []).find(
                (m: any) => m.rota === item.rota && m.titulo === item.label,
              )
              if (!reg) return true
              let lista: string[] = []
              try {
                const raw = reg.empresas
                if (Array.isArray(raw)) lista = raw.map(String)
                else if (typeof raw === 'string' && raw.trim()) {
                  const p = JSON.parse(raw)
                  lista = Array.isArray(p) ? p.map(String) : []
                }
              } catch (_) {
                lista = []
              }
              if (!lista.length) return true
              return lista.indexOf(String(selectedCompany)) >= 0
            })
            if (visiveis.length === 0) return null
            const aberta = secaoAberta(section.title)
            return (
              <div key={section.title} className="space-y-1">
                {/* CABEÇALHO RECOLHÍVEL DA SEÇÃO — clique expande/recolhe as
                    telas do grupo (árvore igual ao painel admin do Foldbox). */}
                <button
                  type="button"
                  onClick={() => gravarSecoes({ ...secoesAbertas, [section.title]: !aberta })}
                  aria-expanded={aberta}
                  className="w-full flex items-center gap-1.5 px-3 text-[11px] font-bold tracking-wider text-emerald-100/60 uppercase hover:text-emerald-100/90 transition-colors"
                  title={aberta ? 'Recolher telas' : 'Expandir telas'}
                >
                  <ChevronRight
                    className={cn('h-3 w-3 shrink-0 transition-transform', aberta && 'rotate-90')}
                  />
                  <span className="truncate">{section.title}</span>
                  <span className="ml-auto text-[10px] font-semibold opacity-60">
                    {visiveis.length}
                  </span>
                </button>
                <div className={cn('space-y-0.5', !aberta && 'hidden')}>
                  {visiveis.map((item) => {
                    const Icon = item.icon
                    const isActive =
                      item.rota === '/'
                        ? location.pathname === '/'
                        : location.pathname.startsWith(item.rota)
                    // ==================================================
                    // ORDEM DE PRECEDÊNCIA DO RÓTULO (corrigido 28/11/2026)
                    //
                    // O dono: "Sidebar deve exibir exatamente os nomes de
                    // telas e seções da árvore de menus."
                    //
                    // ANTES: o dicionário i18n vinha SEMPRE na frente do
                    // nome do banco. Por isso "Extrafruti Gestão" (árvore)
                    // aparecia como "Desempenho por Unidade" (dicionário) —
                    // trocar o nome na Árvore de Menus não mudava nada.
                    //
                    // AGORA: quando o item veio da ÁRVORE, o título dela é a
                    // verdade e o dicionário serve só de fallback. O
                    // dicionário continua valendo para os itens estáticos e
                    // para a troca de idioma de telas sem árvore.
                    // ==================================================
                    const vemDaArvore = (menusDb || []).some(
                      (m: any) => m.rota === item.rota && m.titulo === item.label,
                    )
                    const CHAVES_I18N: Record<string, string> = {
                      '/': 'dashboard',
                      '/financeiro': 'financeiro',
                      '/desempenho': 'desempenho',
                      '/indicadores': 'indicadores',
                      '/documentos': 'documentos',
                      '/tarefas': 'tarefas',
                      '/projetos': 'projetos',
                      '/atas': 'atas',
                      '/cotacoes': 'cotacoes',
                      '/emails': 'emails',
                      '/contratos': 'contratos',
                      '/parceiros': 'parceiros',
                      '/power-bi': 'powerbi',
                      '/ia': 'ia',
                      '/menus': 'menus',
                      '/acessos': 'acessos',
                      '/configuracoes': 'configuracoes',
                    }
                    const chave = CHAVES_I18N[item.rota]
                    // árvore manda: só traduz quando o item NÃO veio dela
                    const rotulo =
                      !vemDaArvore && chave ? traduzir(idiomaSalvo(), chave) : item.label

                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => {
                          navigate(item.rota)
                          if (onItemClick) onItemClick()
                        }}
                        className={cn(
                          'group relative flex items-center w-full h-[36px] px-3 gap-3 rounded-lg text-[13.5px] font-medium transition-all duration-150 text-left',
                          isActive
                            ? 'bg-white/15 text-white shadow-sm'
                            : 'text-emerald-50/80 hover:text-white hover:bg-white/5',
                        )}
                      >
                        {isActive && (
                          <span className="absolute left-0 top-1.5 bottom-1.5 w-1 bg-emerald-300 rounded-r transition-all duration-150" />
                        )}

                        <Icon
                          className={cn(
                            'h-4 w-4 shrink-0 transition-colors',
                            isActive
                              ? 'text-emerald-300'
                              : 'text-emerald-100/70 group-hover:text-white',
                          )}
                        />
                        <span className="truncate">{rotulo}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
      </nav>

      {/* Rodapé: usuário logado + Sair */}
      <div className="p-3 border-t border-white/10 mt-auto bg-black/10">
        <div className="flex items-center gap-3 p-2 rounded-lg bg-white/5 mb-2">
          <div className="h-9 w-9 rounded-full bg-emerald-700 border border-emerald-300/40 flex items-center justify-center font-semibold text-xs text-white shrink-0 shadow-inner">
            {user?.name
              ? user.name
                  .split(' ')
                  .map((p: string) => p[0])
                  .slice(0, 2)
                  .join('')
                  .toUpperCase()
              : 'U'}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-semibold text-white leading-tight truncate">
              {user?.name || 'Usuário'}
            </div>
            <div className="text-[11px] text-emerald-100/70 leading-tight truncate">
              {user?.cargo || 'Usuário'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            signOut('manual')
            if (onItemClick) onItemClick()
          }}
          className="flex items-center w-full h-[36px] px-3 gap-3 rounded-lg text-[13px] font-medium text-emerald-50/80 hover:text-white hover:bg-white/10 transition-colors text-left"
        >
          <LogOut className="h-4 w-4 text-emerald-100/70" />
          <span>Sair</span>
        </button>
      </div>
    </div>
  )
}

export function Sidebar() {
  const { sidebarOpen, setSidebarOpen, sidebarCollapsed } = useApp()

  return (
    <>
      {/* Desktop Sidebar (fixa, 260px, #1B5E20) — SDB-d: colapsa p/ w-0 (animação) */}
      <aside
        className={cn(
          'hidden lg:flex flex-col fixed top-0 left-0 bottom-0 bg-[#1B5E20] z-40 border-r border-emerald-950/30 select-none shadow-lg overflow-hidden transition-[width] duration-300 ease-in-out',
          sidebarCollapsed ? 'w-0 border-r-0' : 'w-[260px]',
        )}
        aria-hidden={sidebarCollapsed}
      >
        <div className="w-[260px] h-full shrink-0">
          <SidebarContent />
        </div>
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity duration-200"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />

          <div className="relative flex flex-col w-[270px] max-w-[85vw] h-full bg-[#1B5E20] z-50 shadow-2xl animate-in slide-in-from-left duration-250">
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="absolute top-4 right-3 p-1 rounded-md text-emerald-100 hover:text-white hover:bg-white/10 focus:outline-none"
              aria-label="Fechar menu"
            >
              <X className="h-5 w-5" />
            </button>

            <SidebarContent onItemClick={() => setSidebarOpen(false)} />
          </div>
        </div>
      )}
    </>
  )
}
