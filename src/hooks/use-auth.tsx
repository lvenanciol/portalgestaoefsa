import { createContext, useContext, useEffect, useState, useCallback, ReactNode } from 'react'
import pb from '@/lib/pocketbase/client'
import { useNavigate } from 'react-router-dom'

// Fase 3 — Autenticação Skip Cloud: login/logout, timeout de inatividade
// configurável (padrão 30 min) e registro de auditoria via /backend/v1.

const INATIVIDADE_PADRAO_MIN = 30

interface AuthContextType {
  user: any
  isAuthenticated: boolean
  loading: boolean
  timeoutMin: number
  setTimeoutMin: (min: number) => void
  signIn: (email: string, password: string) => Promise<{ error: any }>
  signOut: (motivo?: 'manual' | 'inatividade') => void
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export const useAuth = () => {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used within an AuthProvider')
  return context
}

const AUDIT_KEY = 'pge_audit_logado'

/**
 * GRUPO ADMIN CONHECIDO — 14/12/2026
 * ==================================
 * O id do grupo Admin (`scdvhx...`) é o mesmo em qualquer sessão deste
 * projeto. Guardá-lo aqui evita uma consulta a `grupos_permissao` a cada
 * render só para saber se o usuário é admin.
 *
 * MEDIDO em 14/12/2026: existe UM usuário no grupo Admin (lvenanciol@gmail.com)
 * e oito no Suprimentos. O `GridConfiguravel` travava o padrão das grades no
 * e-mail dele; se a conta mudasse, ninguém mais conseguiria definir padrão.
 */
const GRUPO_ADMIN_ID = 'scdvhx'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<any>(pb.authStore.isValid ? pb.authStore.record : null)

  /**
   * IDENTIDADE GLOBAL PARA AS PREFERÊNCIAS — 02/12/2026 (item 3.0)
   * =============================================================
   * O DONO: "ao reordenar uma coluna nos cards faturamento e CMV a
   * personalização não está persistindo por usuário".
   *
   * CAUSA: `GridConfiguravel` monta a chave como `<email>@<id>` lendo
   * `window.__pgeUserEmail`. Eu ESCREVI a leitura em três lugares e nunca
   * escrevi a variável — ela era sempre `undefined`, então a chave caía em
   * `anon@<id>`. Duas pessoas no mesmo navegador dividiam a configuração, e
   * qualquer troca de sessão parecia "não persistir".
   *
   * CORREÇÃO: a identidade é publicada aqui, no único lugar que conhece o
   * usuário autenticado, e também em `pocketbase_auth` (o outro caminho de
   * leitura usado pelos filtros).
   *
   * `__pgeIsAdmin` foi acrescentado em 14/12/2026 para o padrão das grades
   * deixar de depender de um e-mail fixo. Ele é publicado a partir do
   * `grupo_id` do usuário — sem consulta extra.
   */
  useEffect(() => {
    const publicarIdentidade = () => {
      try {
        const rec: any = pb.authStore.record
        const email = rec?.email || ''
        ;(window as any).__pgeUserEmail = email ? String(email).toLowerCase() : ''
        const gid = String(rec?.grupo_id || '')
        /**
         * DEFEITO CORRIGIDO — 17/12/2026 (item 3)
         * ======================================
         * `GRUPO_ADMIN_ID = 'scdvhx'` é o SUFIXO do id do grupo Admin, cujo
         * id completo é `shq5ts4dhscdvhx`. O teste era
         * `gid.indexOf(GRUPO_ADMIN_ID) === 0`, isto é, "começa com scdvhx" —
         * e o id começa com `shq5ts4d`. Dava SEMPRE falso, então
         * `__pgeIsAdmin` nunca era true e o padrão das grades nunca era
         * republicado: ficou congelado em 14/12 e voltava a brigar com a
         * ordem do usuário a cada montagem.
         *
         * Agora compara o id INTEIRO quando a constante for longa e aceita
         * o sufixo quando for curta.
         */
        const bateAdmin =
          !!gid &&
          (gid === String((window as any).__pgeGrupoAdminId || '') ||
            (GRUPO_ADMIN_ID.length >= 15
              ? gid === GRUPO_ADMIN_ID
              : gid.slice(-GRUPO_ADMIN_ID.length) === GRUPO_ADMIN_ID))
        ;(window as any).__pgeIsAdmin = bateAdmin
      } catch (_) {
        ;(window as any).__pgeUserEmail = ''
        ;(window as any).__pgeIsAdmin = false
      }
    }
    publicarIdentidade()
    const unsub = pb.authStore.onChange(() => publicarIdentidade())
    return () => {
      unsub()
    }
  }, [])
  const [isAuthenticated, setIsAuthenticated] = useState(pb.authStore.isValid)
  const [loading, setLoading] = useState(true)
  const [timeoutMin, setTimeoutMinState] = useState<number>(() => {
    const v = localStorage.getItem('pge_timeout_min')
    return v ? parseInt(v, 10) || INATIVIDADE_PADRAO_MIN : INATIVIDADE_PADRAO_MIN
  })
  const navigate = useNavigate()

  useEffect(() => {
    const unsubscribe = pb.authStore.onChange((_token, record) => {
      setUser(pb.authStore.isValid ? record : null)
      setIsAuthenticated(pb.authStore.isValid)
    })
    if (pb.authStore.isValid) {
      pb.collection('users')
        .authRefresh()
        .catch(() => pb.authStore.clear())
        .finally(() => setLoading(false))
    } else {
      if (pb.authStore.record) pb.authStore.clear() // sessão expirada localmente
      setLoading(false)
    }
    return () => {
      unsubscribe()
    }
  }, [])

  const registrarAuditoria = useCallback((acao: string) => {
    try {
      pb.send('/backend/v1/auditoria', {
        method: 'POST',
        body: JSON.stringify({ acao }),
      })
    } catch (_) {
      // auditoria é best-effort: falha de rede não deve bloquear o fluxo
    }
  }, [])

  const signOut = useCallback(
    (motivo: 'manual' | 'inatividade' = 'manual') => {
      registrarAuditoria(motivo === 'inatividade' ? 'logout_inatividade' : 'logout')
      // T8: encerra a integração Sankhya junto com a sessão do portal
      try {
        pb.send('/backend/v1/sankhya/logout-sessao', { method: 'POST', body: '{}' })
      } catch (_) {
        /* best-effort: falha de rede não bloqueia o logout do portal */
      }
      pb.authStore.clear()
      localStorage.removeItem(AUDIT_KEY)
      navigate('/login', { replace: true })
    },
    [registrarAuditoria, navigate],
  )
  useEffect(() => {
    if (!isAuthenticated) return
    let timer: ReturnType<typeof setTimeout>
    const reset = () => {
      clearTimeout(timer)
      timer = setTimeout(() => signOut('inatividade'), timeoutMin * 60 * 1000)
    }
    const eventos = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart']
    eventos.forEach((ev) => window.addEventListener(ev, reset, { passive: true }))
    reset()
    return () => {
      clearTimeout(timer)
      eventos.forEach((ev) => window.removeEventListener(ev, reset))
    }
  }, [isAuthenticated, timeoutMin, signOut])

  const signIn = async (email: string, password: string) => {
    try {
      await pb.collection('users').authWithPassword(email, password)
      localStorage.setItem(AUDIT_KEY, '1')
      registrarAuditoria('login')
      return { error: null }
    } catch (error) {
      return { error }
    }
  }

  const setTimeoutMin = (min: number) => {
    setTimeoutMinState(min)
    localStorage.setItem('pge_timeout_min', String(min))
  }

  return (
    <AuthContext.Provider
      value={{ user, isAuthenticated, loading, timeoutMin, setTimeoutMin, signIn, signOut }}
    >
      {children}
    </AuthContext.Provider>
  )
}
