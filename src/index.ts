// shalom-api: SDK de la API de Shalom de Mathyu's APIs (https://shalom.mathyusolutions.com).
// No es un producto oficial de Shalom Empresarial S.A.C. ni está afiliado a ella.

import { HttpClient, type ClientOptions } from './client.js';
import {
  chunk,
  nearParam,
  type Agency,
  type AgencyFilters,
  type AgencySearch,
  type Place,
  type SubscribeResult,
  type Subscription,
  type TrackingResult,
} from './courier-types.js';
import { webhooksApi } from './webhooks.js';

export { MathyuApiError, DEFAULT_BASE_URL, type ClientOptions } from './client.js';
export type * from './courier-types.js';
export { verifyWebhook, type WebhookEvent, type TrackingUpdated, type WebhookConfigInput } from './webhooks.js';

/** Una guía de Shalom: número de orden y clave (código) de 4 caracteres. */
export interface ShalomGuide {
  orderNumber: string;
  orderCode: string;
}

export type BoxSize = 'envelope' | 'xxs' | 'xs' | 's' | 'm' | 'l';
export type ShalomPackage = BoxSize | 'custom';

export interface AgencyLimit {
  /** El texto de Shalom, tal cual ("HASTA PAQUETE M"). */
  label: string;
  maxPackage: BoxSize | null;
  maxWeightKg: number | null;
  maxVolumeM3: number | null;
}

export interface ShalomAgency extends Agency {
  /** Acepta envíos aéreos. */
  airService?: boolean;
  /** Se puede despachar desde aquí (algunas solo reciben). */
  sendsShipments?: boolean;
  receiveLimit?: AgencyLimit | null;
  sendLimit?: AgencyLimit | null;
}

export interface ShalomAgencySearch extends AgencySearch {
  /** Solo agencias con servicio aéreo. */
  air?: boolean;
}

export interface QuoteInput {
  /** `code` de la agencia de origen (de `agencies.list`). */
  origin: string;
  /** `code` de la agencia de destino. */
  destination: string;
  /** Envío aéreo. Por defecto, terrestre. */
  air?: boolean;
  /** Suma el recargo por entregar a domicilio. */
  homeDelivery?: boolean;
}

export interface ShalomQuote {
  origin: { code: string; name: string };
  destination: { code: string; name: string };
  service: 'ground' | 'air';
  leadTime: string | null;
  distanceKm: number | null;
  currency: 'PEN';
  /** Mínimo por carga (peso o volumen). */
  minimumCharge: number | null;
  /** Precio por tamaño de caja, en soles. */
  packages: Record<BoxSize, number | null>;
  homeDelivery?: Array<{ size: string; price: number }>;
  raw?: unknown;
}

export type Declaration = 'documents' | 'clothes' | 'appliances' | 'shoes' | 'parts' | 'toys' | 'cosmetics' | 'tools';

export interface Parcel {
  /** Identificador de la cuenta de Shalom Pro, si tienes varias conectadas. */
  account?: string;
  origin: string;
  destination: string;
  air?: boolean;
  package: ShalomPackage;
  /** Con `package: "custom"`: peso (hasta 500 kg) y medidas (hasta 150 cm por lado). */
  weightKg?: number;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
}

export interface ShipmentInput extends Parcel {
  /** Bultos, de 1 a 99. Por defecto 1. */
  quantity?: number;
  /** Quién paga: `sender` (al dejar el paquete) o `recipient` (al recoger). */
  payer?: 'sender' | 'recipient';
  recipient: {
    /** DNI (8), CE (9), RUC (11) o pasaporte (12). */
    document: string;
    name: string;
    /** Requeridos salvo con RUC. */
    paternalSurname?: string;
    maternalSurname?: string;
    /** Celular de 9 dígitos. */
    phone?: string;
    email?: string;
  };
  /** Lo que envías (declaración jurada). Hace falta si ni tú ni el destinatario tienen RUC. */
  declaration?: Declaration;
  [extra: string]: unknown;
}

export interface ShalomShipment {
  account: string;
  /** Con `orderCode` sirve para `track`. */
  orderNumber: string;
  series: string | null;
  orderCode: string | null;
  /** Clave de 4 dígitos con la que se recoge el envío. Entrégala solo al destinatario. */
  securityCode: string;
  oseId: string;
  price: number | null;
  currency: 'PEN';
  service: 'ground' | 'air';
  package: ShalomPackage;
  quantity: number;
  payer: 'sender' | 'recipient';
  origin: { code: string; name: string };
  destination: { code: string; name: string };
  recipient: { document: string; alreadyRegistered: boolean };
  declaration: Declaration | null;
  label: string;
  ticket: string;
  raw?: unknown;
}

export interface ShipmentQuote {
  account: string;
  service: 'ground' | 'air';
  package: ShalomPackage;
  weightKg: number | null;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
  /** Flete de un bulto, en soles. */
  price: number;
  currency: 'PEN';
  origin: { code: string; name: string };
  destination: { code: string; name: string };
}

export interface ProAccount {
  account: string;
  email: string;
  [field: string]: unknown;
}

const raw = (o?: { raw?: boolean }) => (o?.raw ? { raw: true } : undefined);

/**
 * Cliente de la API de Shalom: rastreo de guías, agencias, cotización, guías con Shalom Pro y webhooks.
 *
 * ```ts
 * import { Shalom } from 'shalom-api';
 * const shalom = new Shalom({ apiKey: process.env.MATHYU_API_KEY });
 * const envio = await shalom.track({ orderNumber: '12345678', orderCode: 'AB12' });
 * ```
 */
export class Shalom {
  private readonly http: HttpClient;

  constructor(options: ClientOptions = {}) {
    this.http = new HttpClient(options);
    this.webhooks = webhooksApi(this.http);
  }

  /** Rastrea una guía de Shalom (número + clave). */
  track(guide: ShalomGuide, options?: { raw?: boolean }): Promise<TrackingResult> {
    return this.http.request('POST', '/shalom/track', { body: guide, query: raw(options) });
  }

  /**
   * Rastrea varias guías. La API acepta 20 por llamada: si pasas más, se mandan en tandas.
   * Mismo orden que la lista; `null` en las que Shalom no tiene con esa clave.
   */
  async trackMany(guides: ShalomGuide[], options?: { raw?: boolean }): Promise<Array<TrackingResult | null>> {
    const out: Array<TrackingResult | null> = [];
    for (const orders of chunk(guides, 20)) {
      out.push(
        ...(await this.http.request<Array<TrackingResult | null>>('POST', '/shalom/track/batch', {
          body: { orders },
          query: raw(options),
        })),
      );
    }
    return out;
  }

  /** Cotiza un envío entre dos agencias: precio por tamaño de caja y tiempo de llegada. */
  quote(input: QuoteInput): Promise<ShalomQuote> {
    return this.http.request('POST', '/shalom/quote', { body: input });
  }

  readonly agencies = {
    /** Todas las agencias de Shalom (más de 550), con filtros opcionales. */
    list: (filters: AgencyFilters = {}): Promise<ShalomAgency[]> =>
      this.http.request('GET', '/shalom/agencies', { query: { ...filters } }),

    /** Busca agencias por ubicación, servicio aéreo o cercanía a un punto. */
    search: (params: ShalomAgencySearch = {}): Promise<ShalomAgency[]> => {
      const { near, ...rest } = params;
      return this.http.request('GET', '/shalom/agencies/search', { query: { ...rest, near: nearParam(near) } });
    },
  };

  readonly locations = {
    departments: (): Promise<Place[]> => this.http.request('GET', '/shalom/locations/departments'),
    provinces: (department: string): Promise<Place[]> =>
      this.http.request('GET', `/shalom/locations/departments/${encodeURIComponent(department)}/provinces`),
    districts: (department: string, province: string): Promise<Place[]> =>
      this.http.request(
        'GET',
        `/shalom/locations/departments/${encodeURIComponent(department)}/provinces/${encodeURIComponent(province)}/districts`,
      ),
  };

  /** Guías creadas con tu cuenta de Shalom Pro. */
  readonly shipments = {
    /** Crea una guía. No se reintenta sola: si falla por red, revisa antes de repetirla. */
    create: (input: ShipmentInput, options?: { raw?: boolean }): Promise<ShalomShipment> =>
      this.http.request('POST', '/shalom/shipments', { body: input, query: raw(options), retry: false }),

    /** Tarifa de Shalom Pro para un bulto, sin crear la guía. */
    quote: (parcel: Parcel): Promise<ShipmentQuote> =>
      this.http.request('POST', '/shalom/shipments/quote', { body: parcel }),

    /** Rótulo en PDF para pegar en la caja. */
    label: (oseId: string, options?: { account?: string }): Promise<Uint8Array> =>
      this.http.request('GET', `/shalom/shipments/${encodeURIComponent(oseId)}/label`, {
        query: { account: options?.account },
        as: 'pdf',
      }),

    /** Ticket en PDF (comprobante del envío). */
    ticket: (oseId: string, options?: { account?: string }): Promise<Uint8Array> =>
      this.http.request('GET', `/shalom/shipments/${encodeURIComponent(oseId)}/ticket`, {
        query: { account: options?.account },
        as: 'pdf',
      }),
  };

  /** Cuentas de Shalom Pro conectadas (para crear guías). */
  readonly pro = {
    /** Conecta una cuenta. Sin `account`, es la cuenta por defecto. La contraseña se guarda cifrada. */
    connect: (credentials: { email: string; password: string }, account?: string): Promise<ProAccount> =>
      this.http.request('PUT', account ? `/shalom/pro/accounts/${encodeURIComponent(account)}` : '/shalom/pro/account', {
        body: credentials,
        retry: false,
      }),
    list: (): Promise<ProAccount[]> => this.http.request('GET', '/shalom/pro/accounts'),
    get: (account?: string): Promise<ProAccount> =>
      this.http.request('GET', account ? `/shalom/pro/accounts/${encodeURIComponent(account)}` : '/shalom/pro/account'),
    disconnect: (account?: string): Promise<unknown> =>
      this.http.request('DELETE', account ? `/shalom/pro/accounts/${encodeURIComponent(account)}` : '/shalom/pro/account'),
  };

  /** Tu webhook: a dónde llegan los avisos de las guías vigiladas (el mismo para Shalom y Olva). */
  readonly webhooks: ReturnType<typeof webhooksApi>;

  /** Vigila guías: la API avisa a tu webhook cada vez que cambian de estado. */
  readonly tracking = {
    subscribe: (guide: ShalomGuide): Promise<SubscribeResult> =>
      this.http.request('POST', '/shalom/tracking/subscriptions', { body: guide }),
    list: (options?: { includeInactive?: boolean }): Promise<Subscription[]> =>
      this.http.request('GET', '/shalom/tracking/subscriptions', { query: { includeInactive: options?.includeInactive } }),
    unsubscribe: (orderNumber: string): Promise<{ orderNumber: string; active: false }> =>
      this.http.request('DELETE', '/shalom/tracking/subscriptions', { query: { orderNumber } }),
  };
}

export default Shalom;
