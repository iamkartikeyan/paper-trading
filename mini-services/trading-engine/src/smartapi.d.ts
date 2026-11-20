/** Ambient declaration for smartapi-javascript (untyped upstream package). */
declare module 'smartapi-javascript' {
  export class SmartAPI {
    constructor(opts: { api_key: string; clientcode?: string })
    generateSession(clientCode: string, pin: string, totp: string): Promise<{
      status?: boolean
      data?: {
        jwtToken: string
        feedToken: string
        refreshToken?: string
        clientcode?: string
      }
    }>
    logout(): Promise<unknown>
  }
  export class WebSocketV2 {
    constructor(opts: { jwttoken: string; apikey: string; clientcode: string; feedtype: string })
    connect(): Promise<unknown>
    fetchData(action: Record<string, unknown>): void
    close(): void
    on(event: string, cb: (payload: unknown) => void): void
  }
  export class WebSocket {
    constructor(opts: Record<string, unknown>)
  }
  export class WSOrderUpdates {
    constructor(opts: Record<string, unknown>)
  }
  export class WebSocketClient {
    constructor(opts: Record<string, unknown>)
  }
}
