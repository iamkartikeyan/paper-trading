'use client'

import { useState } from 'react'
import { motion } from 'framer-motion'
import { useHashRoute, navigate } from '@/lib/hash-router'
import { useAuthStore } from '@/stores/auth-store'
import { api } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'
import { Mail, Lock, User as UserIcon, ArrowRight, Loader2, BadgeCheck, KeyRound, Zap } from 'lucide-react'
import { BrandMark, BrandText } from '../brand-logo'

type Mode = 'login' | 'signup' | 'forgot' | 'reset' | 'verify'

export function LoginView({ mode: initialMode }: { mode: Mode }) {
  const route = useHashRoute()
  const [mode, setMode] = useState<Mode>(initialMode)
  const [busy, setBusy] = useState(false)
  const setTokens = useAuthStore(s => s.setTokens)
  const [verifyDone, setVerifyDone] = useState<boolean | null>(null)
  const [resetToken, setResetToken] = useState(route.query.get('token') ?? '')

  // email-verify flow (arrives via ?token=)
  const verifyToken = route.query.get('token')
  if (mode === 'verify' && verifyToken && verifyDone === null) {
    setVerifyDone(undefined) // loading
    api(`/api/auth/verify-email?token=${encodeURIComponent(verifyToken)}`)
      .then(() => {
        setVerifyDone(true)
        toast.success('Email verified — sign in to start trading')
      })
      .catch((e: Error) => {
        setVerifyDone(false)
        toast.error(e.message)
      })
  }

  const [form, setForm] = useState({ name: '', email: '', password: '' })
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, [k]: e.target.value }))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      if (mode === 'login') {
        const res = await api<{ accessToken: string; refreshToken: string; user: any }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email: form.email, password: form.password }),
        })
        setTokens(res.accessToken, res.refreshToken, res.user)
        toast.success(`Welcome back, ${res.user.name.split(' ')[0]}!`)
        navigate('/dashboard')
      } else if (mode === 'signup') {
        const res = await api<{ devVerifyUrl?: string; message: string }>('/api/auth/signup', {
          method: 'POST',
          body: JSON.stringify(form),
        })
        toast.success('Account created — verify your email to activate ₹10,00,000 virtual capital')
        if (res.devVerifyUrl) {
          // DEV transport (console email): surface the link so the flow is completable in the sandbox
          toast.info('Dev mode: verify instantly via the link shown below', { duration: 12000 })
          setMode('signup-done' as never)
          setVerifyLink(res.devVerifyUrl)
        } else {
          setMode('login')
        }
      } else if (mode === 'forgot') {
        const res = await api<{ devResetUrl?: string; message: string }>('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email: form.email }),
        })
        toast.success('If the account exists, a reset link has been sent')
        if (res.devResetUrl) {
          setMode('forgot-done' as never)
          setResetLink(res.devResetUrl)
        }
      } else if (mode === 'reset') {
        await api('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ token: resetToken, password: form.password }),
        })
        toast.success('Password updated — sign in with your new password')
        setMode('login')
      }
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const [verifyLink, setVerifyLink] = useState<string | null>(null)
  const [resetLink, setResetLink] = useState<string | null>(null)

  const demoLogin = async () => {
    setBusy(true)
    try {
      const res = await api<{ accessToken: string; refreshToken: string; user: any; demo?: boolean }>('/api/auth/demo', {
        method: 'POST',
      })
      setTokens(res.accessToken, res.refreshToken, res.user)
      toast.success('Demo mode on — ₹10,00,000 virtual capital ready')
      navigate('/dashboard')
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const titles: Record<string, { title: string; sub: string }> = {
    login: { title: 'Welcome back', sub: 'Sign in to your virtual trading floor' },
    signup: { title: 'Create your account', sub: '₹10,00,000 virtual capital. Zero real risk.' },
    forgot: { title: 'Forgot password', sub: 'We will email you a reset link' },
    reset: { title: 'Set a new password', sub: 'Choose a strong password (min 8 chars)' },
    verify: { title: 'Verifying your email…', sub: 'One moment' },
    'signup-done': { title: 'Check your inbox', sub: 'Click the verification link to activate your account' },
    'forgot-done': { title: 'Check your inbox', sub: 'Reset link sent (valid 1 hour)' },
  }
  const t = titles[mode] ?? titles.login

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.45, ease: 'easeOut' }}
        className="w-full max-w-[420px]"
      >
        <div className="mb-7 flex flex-col items-center gap-3 text-center">
          <BrandMark size={56} className="drop-shadow-xl" />
          <div>
            <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold">
              <BrandText className="text-2xl" />
            </h1>
            <p className="mt-1 text-xs tracking-wide text-muted-foreground">REAL DATA · FAKE MONEY · REAL EMOTIONS</p>
          </div>
        </div>

        <div className="glass rounded-2xl p-6 shadow-2xl shadow-black/40 sm:p-7">
          <h2 className="font-[family-name:var(--font-display)] text-lg font-semibold">{t.title}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{t.sub}</p>

          {mode === 'verify' ? (
            <div className="flex flex-col items-center gap-3 py-10">
              {verifyDone === undefined && <Loader2 className="h-7 w-7 animate-spin text-primary" />}
              {verifyDone === true && <BadgeCheck className="h-10 w-10 text-up" />}
              {verifyDone === false && <p className="text-sm text-down">Invalid or expired verification link.</p>}
              {verifyDone === true && (
                <Button onClick={() => setMode('login')} className="mt-2 w-full gradient-primary text-foreground">
                  Continue to sign in <ArrowRight className="ml-1 h-4 w-4" />
                </Button>
              )}
            </div>
          ) : mode === 'signup-done' ? (
            <div className="space-y-4 py-4">
              <div className="flex items-center gap-2.5 rounded-xl border border-primary/30 bg-primary/10 p-3 text-sm">
                <Mail className="h-4 w-4 shrink-0 text-primary" />
                <span>Dev email transport: use this link to verify (production sends real email):</span>
              </div>
              {verifyLink && (
                <a href={verifyLink} className="block break-all rounded-lg border border-border bg-muted/70 p-3 text-xs text-primary underline underline-offset-2 hover:bg-white/10">
                  {verifyLink}
                </a>
              )}
              <Button variant="outline" className="w-full border-white/15" onClick={() => setMode('login')}>
                Back to sign in
              </Button>
            </div>
          ) : mode === 'forgot-done' ? (
            <div className="space-y-4 py-4">
              <div className="flex items-center gap-2.5 rounded-xl border border-primary/30 bg-primary/10 p-3 text-sm">
                <Mail className="h-4 w-4 shrink-0 text-primary" />
                <span>Dev email transport — reset link (valid 1 hour):</span>
              </div>
              {resetLink && (
                <a href={resetLink} className="block break-all rounded-lg border border-border bg-muted/70 p-3 text-xs text-primary underline underline-offset-2 hover:bg-white/10">
                  {resetLink}
                </a>
              )}
              <Button variant="outline" className="w-full border-white/15" onClick={() => setMode('login')}>
                Back to sign in
              </Button>
            </div>
          ) : (
            <form onSubmit={submit} className="mt-5 space-y-4">
              {mode === 'signup' && (
                <div className="space-y-1.5">
                  <Label htmlFor="name">Full name</Label>
                  <div className="relative">
                    <UserIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input id="name" value={form.name} onChange={set('name')} placeholder="Ananya Sharma" className="border-border bg-muted pl-9" required minLength={2} />
                  </div>
                </div>
              )}

              {(mode === 'login' || mode === 'signup' || mode === 'forgot') && (
                <div className="space-y-1.5">
                  <Label htmlFor="email">Email</Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input id="email" type="email" value={form.email} onChange={set('email')} placeholder="you@example.com" className="border-border bg-muted pl-9" required autoComplete="email" />
                  </div>
                </div>
              )}

              {mode === 'reset' && (
                <div className="space-y-1.5">
                  <Label htmlFor="rtoken">Reset token</Label>
                  <div className="relative">
                    <KeyRound className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input id="rtoken" value={resetToken} onChange={e => setResetToken(e.target.value)} className="border-border bg-muted pl-9 font-mono text-xs" required />
                  </div>
                </div>
              )}

              {(mode === 'login' || mode === 'signup' || mode === 'reset') && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password">{mode === 'reset' ? 'New password' : 'Password'}</Label>
                    {mode === 'login' && (
                      <button type="button" onClick={() => setMode('forgot')} className="text-xs text-primary hover:underline">
                        Forgot?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="password"
                      type="password"
                      value={form.password}
                      onChange={set('password')}
                      placeholder={mode === 'login' ? 'Your password' : 'Minimum 8 characters'}
                      className="border-border bg-muted pl-9"
                      required
                      minLength={mode === 'login' ? 1 : 8}
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    />
                  </div>
                </div>
              )}

              <motion.button
                type="submit"
                disabled={busy}
                whileTap={{ scale: 0.97 }}
                className="gradient-primary flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold text-foreground shadow-lg shadow-emerald-900/40 transition disabled:opacity-60"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {mode === 'login' && 'Sign in'}
                {mode === 'signup' && 'Create account & get ₹10L'}
                {mode === 'forgot' && 'Send reset link'}
                {mode === 'reset' && 'Set new password'}
                {!busy && <ArrowRight className="h-4 w-4" />}
              </motion.button>

              {mode === 'login' && (
                <>
                  <div className="flex items-center gap-3 py-1">
                    <span className="h-px flex-1 bg-white/8" />
                    <span className="text-[11px] text-muted-foreground">OR</span>
                    <span className="h-px flex-1 bg-white/8" />
                  </div>
                  <a
                    href="/api/auth/google/start"
                    className="flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-white/12 bg-muted text-sm font-medium transition hover:border-white/25 hover:bg-white/[0.07]"
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1Z" />
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z" />
                      <path fill="#FBBC05" d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84Z" />
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15A11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38Z" />
                    </svg>
                    Continue with Google
                  </a>
                  <motion.button
                    type="button"
                    onClick={demoLogin}
                    disabled={busy}
                    whileTap={{ scale: 0.97 }}
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-primary/40 bg-primary/10 text-sm font-semibold text-primary shadow-sm transition hover:border-primary/60 hover:bg-primary/15 disabled:opacity-60"
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                    One-click Demo — instant ₹10L account
                  </motion.button>
                </>
              )}
            </form>
          )}

          {(mode === 'login' || mode === 'signup') && (
            <p className="mt-5 text-center text-sm text-muted-foreground">
              {mode === 'login' ? (
                <>
                  New here?{' '}
                  <button onClick={() => setMode('signup')} className="font-medium text-primary hover:underline">
                    Create an account
                  </button>
                </>
              ) : (
                <>
                  Already trading?{' '}
                  <button onClick={() => setMode('login')} className="font-medium text-primary hover:underline">
                    Sign in
                  </button>
                </>
              )}
            </p>
          )}
          {mode === 'forgot' && (
            <p className="mt-5 text-center text-sm text-muted-foreground">
              <button onClick={() => setMode('login')} className="font-medium text-primary hover:underline">
                ← Back to sign in
              </button>
            </p>
          )}
        </div>

        <p className="mt-5 text-center text-[11px] leading-relaxed text-muted-foreground">
          Live NSE/BSE prices via real market data feeds. Virtual money only — no real funds, ever.
        </p>
      </motion.div>
    </div>
  )
}
