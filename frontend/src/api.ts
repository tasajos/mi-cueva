export class ApiError extends Error { constructor(msg: string, public status: number) { super(msg); } }

export async function api<T = any>(path: string, opts: { method?: string; body?: any; form?: FormData } = {}): Promise<T> {
  const init: RequestInit = { method: opts.method || (opts.body || opts.form ? 'POST' : 'GET'), credentials: 'same-origin' };
  if (opts.form) init.body = opts.form;
  else if (opts.body !== undefined) { init.body = JSON.stringify(opts.body); init.headers = { 'Content-Type': 'application/json' }; }
  const res = await fetch('/api' + path, init);
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error || 'Algo salió mal. Intenta de nuevo.', res.status);
  return data as T;
}

export type Role = 'student' | 'owner' | 'specialist' | 'admin';
export interface User { id: number; role: Role; full_name: string; email: string; whatsapp?: string | null; university_id?: number | null }
export interface University { id: number; name: string; city: string; lat: number; lng: number }
export interface Amenity { id: number; name: string; icon?: string | null }
export interface Photo { id: number; url: string }
export interface Transport { id?: number; kind: 'bus' | 'minibus' | 'train' | 'bike' | 'other'; name: string; distance_m?: number | null }
export type PType = 'room' | 'shared_room' | 'studio' | 'apartment';
export type CostKey = 'cost_electricity' | 'cost_water' | 'cost_internet' | 'cost_fees';
export interface Property {
  id: number; owner_id: number; title: string; description?: string | null; type: PType; price_month: number; deposit?: number | null;
  /** Dirección exacta: solo la reciben el propietario y el admin. En público va public_zone. */
  address?: string; public_zone?: string | null; city: string; lat?: number; lng?: number; public_lat: number; public_lng: number; whatsapp?: string;
  garage: 'none' | 'car' | 'motorcycle' | 'both'; pets_allowed: boolean | number; internet: 'none' | 'own' | 'shared'; water: 'own' | 'shared' | 'included';
  furnished: boolean | number; private_bathroom: boolean | number; gender_policy: 'any' | 'women' | 'men'; min_months: number; rules?: string | null;
  status: 'draft' | 'pending' | 'published' | 'paused' | 'rented' | 'rejected' | 'blocked'; reject_reason?: string | null; views: number;
  available_from?: string | null; last_confirmed_at?: string | null; published_at?: string | null;
  cost_electricity?: number | null; cost_water?: number | null; cost_internet?: number | null; cost_fees?: number | null; total_month?: number;
  created_at: string; updated_at: string; distance_m?: number | null; owner_name?: string; owner_email?: string;
  photos: Photo[]; amenities: Amenity[]; transport: Transport[]; isFavorite?: boolean;
  /** Solo en «Mis inmuebles»: visitas agendadas que aún no pasaron. */
  upcoming_visits?: number;
  transit_lines?: number; transit_near?: { id: string; ref: string; name: string; kind: string; distance_m: number }[];
  /** Solo en el comparador, con una universidad elegida: cómo llegar desde la zona pública. */
  commute?: Commute;
}
/** walk = conviene caminar · transit = mejor opción en trufi/micro · none = sin ruta conocida. */
export interface Commute { kind: 'walk' | 'transit' | 'none'; minutes: number | null; legs: { kind: string; ref: string; name: string }[]; walk_m: number; fare: number | null }
