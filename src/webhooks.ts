// Webhooks de Mathyu's APIs: configurarlos y verificar la firma de cada aviso.

import type { HttpClient } from './client.js';
import type { ShipmentStatus, TrackingEvent, TrackingResult } from './courier-types.js';

export interface WebhookConfigInput {
  /** HTTPS a un host público. */
  url: string;
  enabled?: boolean;
  /** Genera un secreto nuevo (el anterior deja de valer). */
  rotateSecret?: boolean;
}

/** Cuerpo de cada aviso que llega a tu webhook. */
export interface WebhookEvent<T = unknown> {
  id: string;
  type: 'tracking.updated' | 'webhook.test' | string;
  createdAt: string;
  data: T;
}

/** `data` de un evento `tracking.updated`: el rastreo actual más el estado anterior. */
export interface TrackingUpdated extends TrackingResult {
  previousStatus: ShipmentStatus | null;
  lastEvent: TrackingEvent | null;
}

export function webhooksApi(http: HttpClient) {
  return {
    /** Configuración actual (el secreto viene enmascarado). */
    get: (): Promise<unknown> => http.request('GET', '/webhooks'),
    /** Crea o cambia el webhook. Al crearlo (o con `rotateSecret`) la respuesta trae el secreto: guárdalo. */
    set: (config: WebhookConfigInput): Promise<unknown> => http.request('PUT', '/webhooks', { body: config }),
    /** Borra el webhook (las guías se siguen vigilando, sin avisos). */
    remove: (): Promise<unknown> => http.request('DELETE', '/webhooks'),
    /** Manda un evento `webhook.test` ahora y devuelve el resultado. */
    test: (): Promise<unknown> => http.request('POST', '/webhooks/test', { retry: false }),
    /** Historial de entregas: estado, intentos y último error. */
    deliveries: (query: { page?: number; limit?: number } = {}): Promise<unknown> =>
      http.request('GET', '/webhooks/deliveries', { query: { ...query } }),
    /** Reenvía una entrega (también las que se dieron por perdidas). */
    redeliver: (id: string): Promise<unknown> =>
      http.request('POST', `/webhooks/deliveries/${encodeURIComponent(id)}/redeliver`, { retry: false }),
  };
}

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Verifica la cabecera `x-mathyu-signature` (`t=<unix>,v1=<HMAC-SHA256(secreto, "<t>.<cuerpo>")>`)
 * de un aviso. Pásale el cuerpo **tal como llegó** (texto, sin volver a serializar el JSON).
 * Rechaza firmas de más de `toleranceSeconds` (por defecto 300) para que no se reusen.
 */
export async function verifyWebhook(params: {
  payload: string;
  signature: string | null | undefined;
  secret: string;
  toleranceSeconds?: number;
}): Promise<boolean> {
  const { payload, signature, secret, toleranceSeconds = 300 } = params;
  if (!signature) return false;
  const parts = Object.fromEntries(
    signature.split(',').map((p) => {
      const i = p.indexOf('=');
      return [p.slice(0, i).trim(), p.slice(i + 1).trim()];
    }),
  );
  const t = Number(parts.t);
  if (!Number.isFinite(t) || !parts.v1) return false;
  if (Math.abs(Date.now() / 1000 - t) > toleranceSeconds) return false;

  const subtle = (globalThis as { crypto?: Crypto }).crypto?.subtle;
  if (!subtle) throw new Error('verifyWebhook necesita Web Crypto (Node 20 o superior).');
  const enc = new TextEncoder();
  const key = await subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const expected = hex(await subtle.sign('HMAC', key, enc.encode(`${t}.${payload}`)));
  return safeEqual(expected, parts.v1);
}
