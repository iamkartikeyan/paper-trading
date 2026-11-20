'use client'

/** API Docs — Swagger UI rendered from /api/openapi.json (loaded from CDN in the user's browser). */
import { useEffect, useRef, useState } from 'react'
import { BookOpen, ExternalLink } from 'lucide-react'

export function ApiDocsView() {
  const ref = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    // Swagger UI from CDN — runs in the visitor's browser
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = 'https://unpkg.com/swagger-ui-dist@5.17.14/swagger-ui.css'
    document.head.appendChild(link)

    const script = document.createElement('script')
    script.src = 'https://unpkg.com/swagger-ui-dist@5.17.14/swagger-ui-bundle.js'
    script.crossOrigin = 'anonymous'
    script.onload = () => {
       
      const SW = (window as any).SwaggerUIBundle
      if (SW && ref.current) {
        SW({
          url: '/api/openapi',
          domNode: ref.current,
          deepLinking: true,
          docExpansion: 'list',
          defaultModelsExpandDepth: -1,
          tryItOutEnabled: true,
        })
      } else {
        setFailed(true)
      }
    }
    script.onerror = () => setFailed(true)
    document.body.appendChild(script)
    return () => {
      link.remove()
      script.remove()
    }
  }, [])

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 font-[family-name:var(--font-display)] text-xl font-bold sm:text-2xl">
            <BookOpen className="h-5 w-5 text-primary" /> REST API documentation
          </h1>
          <p className="text-xs text-muted-foreground">OpenAPI 3.1 · live spec at <a href="/api/openapi" target="_blank" rel="noreferrer" className="text-primary hover:underline">/api/openapi <ExternalLink className="inline h-3 w-3" /></a></p>
        </div>
      </div>
      {failed ? (
        <div className="glass rounded-2xl p-6 text-sm text-muted-foreground">
          Swagger UI could not load from the CDN (offline?). The raw OpenAPI spec is still available at{' '}
          <a href="/api/openapi" target="_blank" rel="noreferrer" className="text-primary hover:underline">/api/openapi</a>.
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl bg-white" style={{ colorScheme: 'light' }}>
          <div ref={ref} />
        </div>
      )}
    </div>
  )
}
