// Tipos comunes de Shalom y Olva: el rastreo y las agencias vienen normalizados igual en los dos.

/** Estado normalizado del envío, igual para Shalom y Olva. */
export type ShipmentStatus =
  | 'REGISTERED'
  | 'IN_TRANSIT'
  | 'AT_DESTINATION'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'RETURNED'
  | 'INCIDENT'
  | 'UNKNOWN';

export interface TrackingEvent {
  status: ShipmentStatus;
  /** Texto original del courier, sin tocar. */
  rawStatus?: string;
  description?: string;
  location?: string;
  /** Hora de Lima, como la da el courier: "2026-09-24 20:14:33" o solo "2026-09-23". */
  at?: string;
}

export interface TrackingResult {
  carrier: 'shalom' | 'olva';
  trackingNumber: string;
  status: ShipmentStatus;
  delivered: boolean;
  /** Hora de Lima de la entrega, si ya se entregó. */
  deliveredAt: string | null;
  /** Tiempo estimado de llegada que informa el courier ("24 horas"), mientras no se entrega. */
  transitTime: string | null;
  /** Ciudad o agencia de destino según el courier. */
  destination: string | null;
  /** Del más antiguo al más reciente. */
  events: TrackingEvent[];
  /** `shalom-pro`: rastreado con la cuenta de Shalom Pro que creó la guía (solo la etapa actual). */
  source?: 'shalom-pro';
  /** Respuesta cruda del courier: solo con `{ raw: true }` (trae datos personales). */
  raw?: unknown;
}

/** Horario de un día en hora de Lima ("08:00"). `null` = cerrado ese día. */
export interface DaySchedule {
  open: string | null;
  close: string | null;
}

export type WeekDay = 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday';

export interface Agency {
  code: string;
  name: string;
  department?: string;
  province?: string;
  district?: string;
  address?: string;
  /** Ubigeo del INEI (6 dígitos). */
  ubigeo?: string;
  latitude?: number;
  longitude?: number;
  schedule: Record<WeekDay, DaySchedule> | null;
  /** `false` = la agencia solo despacha: no se puede elegir como destino. */
  receivesShipments: boolean;
  /** Distancia al punto `near`, en km (solo en `agencies.search`). */
  distanceKm?: number;
  raw?: unknown;
}

/** Departamento, provincia o distrito: `id` es el ubigeo del INEI (2, 4 o 6 dígitos). */
export interface Place {
  id: string;
  name: string;
}

export interface AgencyFilters {
  /** Texto libre: nombre, dirección o distrito. */
  q?: string;
  department?: string;
  province?: string;
  district?: string;
}

export interface AgencySearch extends AgencyFilters {
  /** Ordena por cercanía a un punto. */
  near?: { lat: number; lng: number };
  /** Con `near`: solo las que estén a esta distancia o menos. */
  radiusKm?: number;
  /** Solo las que reciben envíos (por defecto, `true`). */
  receivesShipments?: boolean;
  /** Hasta 200 (por defecto, 20). */
  limit?: number;
}

/** Guía vigilada: la API avisa a tu webhook cada vez que cambia de estado. */
export interface Subscription {
  id: string;
  carrier: 'shalom' | 'olva';
  orderNumber: string;
  status: ShipmentStatus;
  active: boolean;
  lastCheckedAt: string | null;
  nextCheckAt: string | null;
  createdAt: string;
}

export interface SubscribeResult {
  subscription: Subscription;
  tracking: TrackingResult | null;
  message?: string;
}

/** Parte una lista en trozos de `size`. */
export function chunk<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export function nearParam(near?: { lat: number; lng: number }): string | undefined {
  return near ? `${near.lat},${near.lng}` : undefined;
}
