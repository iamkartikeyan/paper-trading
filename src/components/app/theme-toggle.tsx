'use client'

import { useTheme } from 'next-themes'
import { useEffect, useState } from 'react'
import { Moon, Sun, Monitor } from 'lucide-react'
import { cn } from '@/lib/utils'

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { theme, setTheme, resolvedTheme } = useTheme()
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    const t = window.setTimeout(() => setMounted(true), 0)
    return () => window.clearTimeout(t)
  }, [])

  if (!mounted) {
    return <div className={cn('h-9 w-9', compact && 'h-8 w-8')} />
  }

  const current = theme === 'system' ? 'system' : resolvedTheme
  const next = current === 'dark' ? 'light' : 'dark'

  if (compact) {
    return (
      <button
        onClick={() => setTheme(next)}
        className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        aria-label={`Switch to ${next} mode`}
        title={`Switch to ${next} mode`}
      >
        {current === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>
    )
  }

  return (
    <div className="flex items-center gap-0.5 rounded-lg border border-border bg-muted/60 p-0.5" role="radiogroup" aria-label="Theme">
      <button
        onClick={() => setTheme('light')}
        className={cn('flex h-7 w-7 items-center justify-center rounded-md transition-colors', current === 'light' ? 'bg-card text-amber-accent shadow-sm' : 'text-muted-foreground hover:text-foreground')}
        aria-label="Light mode"
        aria-pressed={current === 'light'}
        title="Light mode"
      >
        <Sun className="h-3.5 w-3.5" />
      </button>
      <button
        onClick={() => setTheme('dark')}
        className={cn('flex h-7 w-7 items-center justify-center rounded-md transition-colors', current === 'dark' ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground')}
        aria-label="Dark mode"
        aria-pressed={current === 'dark'}
        title="Dark mode"
      >
        <Moon className="h-3.5 w-3.5" />
      </button>
      <button
        onClick={() => setTheme('system')}
        className={cn('flex h-7 w-7 items-center justify-center rounded-md transition-colors', theme === 'system' ? 'bg-card text-muted-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
        aria-label="System theme"
        aria-pressed={theme === 'system'}
        title="Match system"
      >
        <Monitor className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}
