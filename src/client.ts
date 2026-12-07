// Cliente HTTP común de los SDK de Mathyu's APIs (shalom-api, olva-api, sunat-api).
// Sin dependencias: usa el fetch global de Node 18+, Deno, Bun o el navegador.

export const DEFAULT_BASE_URL = 'https://mathyu-apis-vzuxpxsama-rj.a.run.app/v1';

export interface ClientOptions {
  /** Tu API key (cabecera `x-api-key`). Si no la pasas, se lee de `process.env.MATHYU_API_KEY`. */
  apiKey?: string;
  /** Por defecto, la API de producción. */
  baseUrl?: string;
  /** Tiempo máximo por intento, en milisegundos. Por defecto 30 000. */
  timeout?: number;
  /**
   * Reintentos ante 429 o 503, respetando la cabecera `Retry-After`. Por defecto 2.
   * Nunca se reintenta lo que crea algo sin clave de idempotencia (una guía, un envío).
   */
  maxRetries?: number;
  /** Otro `fetch`, por ejemplo para tests o un proxy. */
  fetch?: typeof fetch;
}

/** Error de la API: trae el código HTTP, el cuerpo de la respuesta y, si vino, `Retry-After`. */
export class MathyuApiError extends Error {
  readonly status: number;
  readonly body: unknown;
  /** Segundos que la API pide esperar antes de reintentar (429 y 503). */
  readonly retryAfter?: number;

  constructor(status: number, message: string, body: unknown, retryAfter?: number) {
    super(message);
    this.name = 'MathyuApiError';
    this.status = status;
    this.body = body;
    this.retryAfter = retryAfter;
  }
}

type QueryValue = string | number | boolean | undefined | null;

export interface RequestOptions {
  query?: Record<string, QueryValue>;
  body?: unknown;
  headers?: Record<string, string | undefined>;
  /** `pdf` devuelve los bytes (`Uint8Array`) en vez de JSON. */
  as?: 'json' | 'pdf';
  /** Si se puede reintentar ante 429/503. Por defecto, sí. */
  retry?: boolean;
}

const MAX_WAIT_MS = 30_000;

function readEnvKey(): string | undefined {
  const g = globalThis as { process?: { env?: Record<string, string | undefined> } };
  return g.process?.env?.MATHYU_API_KEY;
}

function retryAfterSeconds(res: Response): number | undefined {
  const h = res.headers.get('retry-after');
  if (!h) return undefined;
  const n = Number(h);
  if (Number.isFinite(n)) return Math.max(0, n);
  const at = Date.parse(h);
  return Number.isNaN(at) ? undefined : Math.max(0, Math.ceil((at - Date.now()) / 1000));
}

function errorMessage(status: number, body: unknown): string {
  if (body && typeof body === 'object') {
    const m = (body as { message?: unknown }).message;
    if (Array.isArray(m)) return m.join('; ');
    if (typeof m === 'string') return m;
  }
  if (typeof body === 'string' && body) return body.slice(0, 300);
  return `HTTP ${status}`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class HttpClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeout: number;
  private readonly maxRetries: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ClientOptions = {}) {
    const apiKey = options.apiKey ?? readEnvKey();
    if (!apiKey) {
      throw new Error(
        'Falta la API key: pásala como { apiKey } o define MATHYU_API_KEY. ' +
          'Crea una gratis en https://apis.mathyusolutions.com/register',
      );
    }
    const f = options.fetch ?? globalThis.fetch;
    if (!f) throw new Error('No hay fetch global: usa Node 18 o superior, o pasa { fetch }.');
    this.apiKey = apiKey;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.timeout = options.timeout ?? 30_000;
    this.maxRetries = Math.max(0, options.maxRetries ?? 2);
    this.fetchImpl = f.bind(globalThis);
  }

  async request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
    const url = new URL(this.baseUrl + path);
    for (const [k, v] of Object.entries(opts.query ?? {})) {
      if (v === undefined || v === null) continue;
      url.searchParams.set(k, typeof v === 'boolean' ? (v ? '1' : '0') : String(v));
    }
    const headers: Record<string, string> = {
      'x-api-key': this.apiKey,
      accept: opts.as === 'pdf' ? 'application/pdf' : 'application/json',
    };
    for (const [k, v] of Object.entries(opts.headers ?? {})) if (v !== undefined) headers[k] = v;
    let payload: string | undefined;
    if (opts.body !== undefined) {
      headers['content-type'] = 'application/json';
      payload = JSON.stringify(opts.body);
    }

    const retries = opts.retry === false ? 0 : this.maxRetries;
    for (let attempt = 0; ; attempt++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), this.timeout);
      let res: Response;
      try {
        res = await this.fetchImpl(url, { method, headers, body: payload, signal: ctrl.signal });
      } catch (err) {
        clearTimeout(timer);
        if (ctrl.signal.aborted) throw new Error(`Tiempo de espera agotado (${this.timeout} ms): ${method} ${path}`);
        throw err;
      }
      clearTimeout(timer);

      if (res.ok) {
        if (opts.as === 'pdf') return new Uint8Array(await res.arrayBuffer()) as T;
        const text = await res.text();
        return (text ? JSON.parse(text) : undefined) as T;
      }

      const wait = retryAfterSeconds(res);
      if ((res.status === 429 || res.status === 503) && attempt < retries) {
        const ms = wait !== undefined ? wait * 1000 : 1000 * 2 ** attempt;
        if (ms <= MAX_WAIT_MS) {
          await res.body?.cancel();
          await sleep(ms);
          continue;
        }
      }

      const text = await res.text();
      let body: unknown = text;
      try {
        body = text ? JSON.parse(text) : undefined;
      } catch {
        /* cuerpo que no es JSON */
      }
      throw new MathyuApiError(res.status, errorMessage(res.status, body), body, wait);
    }
  }
}

/** Clave de idempotencia aleatoria (crypto.randomUUID donde exista). */
export function newIdempotencyKey(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
