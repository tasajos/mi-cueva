import { useEffect, useState, type ReactNode, type CSSProperties } from 'react';
import type { CostKey, Property, PType } from './api';

/* ---------- Íconos (trazo simple, 24x24) ---------- */
const paths: Record<string, string> = {
  mail: 'M4 6h16v12H4z M4 7l8 6 8-6',
  down: 'M6 9l6 6 6-6',
  chat: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z M8.5 12h.01 M12 12h.01 M15.5 12h.01',
  users: 'M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20 M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z M20 20v-1.5a3.5 3.5 0 0 0-2.5-3.4 M15.5 4.2a3.5 3.5 0 0 1 0 6.6',
  send: 'M21 3 10 14 M21 3l-7 18-4-7-7-4 18-7Z',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z',
  pin: 'M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12Z M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  car: 'M5 16h14M6.5 16l1.4-5.2A2 2 0 0 1 9.8 9.3h4.4a2 2 0 0 1 1.9 1.5L17.5 16 M4 16v3h3v-3 M17 16v3h3v-3 M7.5 13.5h.01 M16.5 13.5h.01',
  paw: 'M12 20c-3 0-5-1.8-5-3.8 0-2.3 2.4-4.7 5-4.7s5 2.4 5 4.7c0 2-2 3.8-5 3.8Z M6 11a1.6 2 0 1 0 0-.1 M18 11a1.6 2 0 1 0 0-.1 M9.3 7a1.6 2 0 1 0 0-.1 M14.7 7a1.6 2 0 1 0 0-.1',
  wifi: 'M2.5 9a14 14 0 0 1 19 0 M5.5 12.5a9.5 9.5 0 0 1 13 0 M8.7 15.8a5 5 0 0 1 6.6 0 M12 19h.01',
  drop: 'M12 3s6 6.4 6 11a6 6 0 0 1-12 0c0-4.6 6-11 6-11Z',
  bus: 'M6 17V6a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v11 M6 11h12 M6 17h12v2h-2v-2 M8 17v2H6 M8.5 14h.01 M15.5 14h.01',
  sofa: 'M4 11V8a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v3 M3 12a2 2 0 0 1 4 0v2h10v-2a2 2 0 0 1 4 0v5H3Z M5 17v2 M19 17v2',
  bath: 'M4 12h16v2a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5Z M6 12V5a2 2 0 0 1 3.5-1.3 M7 19l-1 2 M17 19l1 2',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z M4 21a8 8 0 0 1 16 0',
  home: 'M3 11 12 4l9 7 M5 10v10h14V10 M10 20v-6h4v6',
  plus: 'M12 5v14M5 12h14',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z M20 20l-4-4',
  shield: 'M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6Z',
  check: 'M5 12.5 10 17 19 7',
  x: 'M6 6l12 12M18 6 6 18',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4Z M10 20a2 2 0 0 0 4 0',
  left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7Z', sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  kitchen: 'M5 3v8a2 2 0 0 0 4 0V3 M7 11v10 M15 21V3c2.5 1 4 3.5 4 7v2h-4',
  laundry: 'M5 3h14v18H5Z M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z M8 6h.01M11 6h.01',
  desk: 'M3 8h18 M5 8v12 M19 8v12 M13 8v6h6',
  closet: 'M5 3h14v18H5Z M12 3v18 M10 11v2 M14 11v2',
  hot: 'M8 21c-2-2-2-4 0-6s2-4 0-6 M14 21c-2-2-2-4 0-6s2-4 0-6',
  grid: 'M4 4h7v7H4Z M13 4h7v7h-7Z M4 13h7v7H4Z M13 13h7v7h-7Z',
  logout: 'M15 4h4v16h-4 M10 16l-4-4 4-4 M6 12h10',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  camera: 'M4 8h3l2-3h6l2 3h3v12H4Z M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
  cap: 'M2 9l10-5 10 5-10 5Z M6 11v5c3 2 9 2 12 0v-5 M22 9v6',
  key: 'M14 10a4 4 0 1 0-1.2 2.8L21 21 M17 17l2-2',
  flag: 'M5 21V4 M5 4h12l-2.5 4L17 12H5',
  cols: 'M4 5h6v14H4Z M14 5h6v14h-6Z',
  cal: 'M4 6h16v14H4Z M4 10h16 M8 3v4 M16 3v4',
  wallet: 'M4 7h15a1 1 0 0 1 1 1v11H5a1 1 0 0 1-1-1Z M4 7l11-3v3 M16 13h.01',
};
export function Icon({ n, s = 20, w = 2, style }: { n: string; s?: number; w?: number; style?: CSSProperties }) {
  return (
    <svg className="ico" width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={style}>
      <path d={paths[n] || paths.home} />
    </svg>
  );
}
export function WaIcon({ s = 22 }: { s?: number }) {
  return (
    <svg width={s} height={s} viewBox="0 0 32 32" aria-hidden="true" className="ico">
      <path fill="currentColor" d="M16 3C9 3 3.3 8.6 3.3 15.6c0 2.4.7 4.7 1.9 6.7L3 29l6.9-2.2a12.7 12.7 0 0 0 6.1 1.5c7 0 12.7-5.6 12.7-12.6S23 3 16 3Zm0 23a10.5 10.5 0 0 1-5.4-1.5l-.4-.2-4.1 1.3 1.3-4-.3-.4a10.3 10.3 0 0 1-1.6-5.6C5.5 9.8 10.2 5.2 16 5.2s10.5 4.6 10.5 10.4S21.8 26 16 26Zm5.8-7.8c-.3-.2-1.9-.9-2.2-1-.3-.1-.5-.2-.7.2l-1 1.2c-.2.2-.4.2-.7.1a8.6 8.6 0 0 1-4.3-3.7c-.3-.6.3-.5.9-1.7.1-.2 0-.4 0-.5l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.2.2 2.1 3.2 5.1 4.5 1.9.8 2.6.9 3.6.7.6-.1 1.9-.8 2.1-1.5.3-.7.3-1.4.2-1.5-.1-.1-.3-.2-.6-.4Z"/>
    </svg>
  );
}

/* ---------- Ilustración de cuarto (para inmuebles sin fotos) ---------- */
const PAL = [
  ['#FFE3C2', '#E4572E', '#3D5A80'], ['#DDF2EE', '#2A9D8F', '#E4572E'], ['#ECE6FA', '#7B61C9', '#FFC857'],
  ['#FFF1CF', '#F4A261', '#3D5A80'], ['#E3EBF5', '#3D5A80', '#E4572E'],
];
export function Scene({ seed = 0, type = 'room' as PType }: { seed?: number; type?: PType }) {
  const [wall, a, b] = PAL[Math.abs(seed) % PAL.length];
  return (
    <svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="400" height="300" fill={wall} />
      <rect y="215" width="400" height="85" fill="#F3E3CC" />
      <rect x="40" y="50" width="120" height="95" rx="8" fill="#fff" stroke={b} strokeWidth="6" />
      <path d="M100 50v95M40 97h120" stroke={b} strokeWidth="4" />
      <circle cx="320" cy="70" r="22" fill="#FFC857" opacity=".9" />
      {type === 'apartment' || type === 'studio' ? (
        <g><rect x="200" y="150" width="170" height="70" rx="16" fill={a} /><rect x="200" y="130" width="40" height="60" rx="12" fill={a} /><rect x="330" y="130" width="40" height="60" rx="12" fill={a} /><rect x="215" y="160" width="140" height="22" rx="8" fill="#fff" opacity=".35" /></g>
      ) : (
        <g><rect x="190" y="160" width="190" height="60" rx="10" fill="#fff" /><rect x="190" y="150" width="60" height="30" rx="12" fill={b} opacity=".85" /><rect x="190" y="180" width="190" height="40" rx="10" fill={a} /><rect x="185" y="120" width="12" height="105" rx="6" fill={b} /></g>
      )}
      <rect x="40" y="165" width="70" height="55" rx="6" fill={b} opacity=".85" /><rect x="52" y="148" width="10" height="20" fill="#52B788" /><circle cx="57" cy="140" r="14" fill="#52B788" />
      {type === 'shared_room' && <rect x="120" y="185" width="60" height="35" rx="8" fill={a} opacity=".7" />}
    </svg>
  );
}

export function Cover({ p, i = 0 }: { p: Pick<Property, 'photos' | 'id' | 'type' | 'title'>; i?: number }) {
  const ph = p.photos?.[i];
  return ph ? <img src={ph.url} alt={p.title} loading="lazy" /> : <NoPhoto />;
}

export function NoPhoto() {
  return <div className="nophoto"><Icon n="camera" s={28} w={1.6} /><span>Sin fotos todavía</span></div>;
}

/* ---------- Tortuga de la portada ---------- */
export function HeroTurtle() {
  return (
    <svg viewBox="0 0 420 300" aria-hidden="true">
      <circle cx="330" cy="70" r="40" fill="#FFC857" />
      <path d="M0 250 Q120 215 220 240 T420 230 V300 H0Z" fill="#26395A" />
      <g className="turtle">
        <rect x="120" y="205" width="34" height="40" rx="14" fill="#A7D86E" />
        <rect x="235" y="205" width="34" height="40" rx="14" fill="#A7D86E" />
        <circle cx="315" cy="195" r="26" fill="#A7D86E" /><circle cx="324" cy="188" r="5" fill="#1E2A22" />
        <path d="M95 225a105 90 0 0 1 210 0Z" fill="#52B788" />
        <path d="M118 225a82 62 0 0 1 164 0" stroke="#2D6A4F" strokeWidth="7" fill="none" />
        <rect x="165" y="105" width="70" height="58" fill="#FFF4E0" />
        <path d="M150 112 200 62l50 50Z" fill="#E4572E" />
        <rect x="190" y="128" width="20" height="35" rx="3" fill="#3D5A80" />
        <rect x="171" y="118" width="14" height="12" fill="#3D5A80" opacity=".6" />
      </g>
    </svg>
  );
}
export function LogoMark({ s = 38 }: { s?: number }) {
  return (
    <svg width={s} height={s} viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#3D5A80" /><rect x="7.5" y="22" width="4.5" height="5.5" rx="1.6" fill="#A7D86E" /><rect x="18" y="22" width="4.5" height="5.5" rx="1.6" fill="#A7D86E" /><circle cx="26.8" cy="20.6" r="2.9" fill="#A7D86E" /><circle cx="27.7" cy="19.9" r=".75" fill="#1E2A22" /><path d="M4.5 24a10.5 9 0 0 1 21 0z" fill="#52B788" /><path d="M7 24a8 6 0 0 1 16 0" stroke="#2D6A4F" strokeWidth="1.3" fill="none" /><rect x="11.8" y="10.5" width="6.4" height="5.5" fill="#FFF4E0" /><path d="M10.4 11.2L15 6.4l4.6 4.8z" fill="#E4572E" /><rect x="14" y="12.6" width="2" height="3.4" fill="#3D5A80" /></svg>
  );
}

/* ---------- Etiquetas ---------- */
export const TYPE: Record<PType, string> = { room: 'Cuarto', shared_room: 'Cuarto compartido', studio: 'Monoambiente', apartment: 'Departamento' };
export const STATUS: Record<string, string> = { draft: 'Borrador', pending: 'En revisión', published: 'Publicado', paused: 'Pausado', rented: 'Alquilado', rejected: 'Rechazado', blocked: 'Bloqueado por el equipo' };
export const COSTS: [CostKey, string][] = [['cost_electricity', 'Luz'], ['cost_water', 'Agua'], ['cost_internet', 'Internet'], ['cost_fees', 'Expensas']];

/* ---------- Disponibilidad y confirmación de anuncios ---------- */
export const CONFIRM_DAYS = 30, EXPIRE_DAYS = 45;
/** 'AAAA-MM-DD' como fecha local (sin corrimiento de zona horaria). */
const ymd = (s: string) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
export const fechaLarga = (s: string) => ymd(s).toLocaleDateString('es-BO', { day: 'numeric', month: 'short', year: 'numeric' });
/** "Disponible desde 1 mar 2027" si la fecha es futura; null si ya está disponible. */
export const availableFrom = (p: Pick<Property, 'available_from'>) => {
  if (!p.available_from) return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return ymd(p.available_from) > today ? `Disponible desde ${fechaLarga(p.available_from)}` : null;
};
/** Días desde que el propietario confirmó que sigue disponible. */
export const daysSinceConfirm = (p: Pick<Property, 'last_confirmed_at'>) =>
  p.last_confirmed_at ? Math.floor((Date.now() - new Date(p.last_confirmed_at).getTime()) / 86400000) : 0;
/**
 * Costo mensual estimado: alquiler + gastos informados (0 = incluido). El agua 'included' cuenta como incluida
 * y sin internet no hay gasto de internet. missing: gastos que el propietario no informó.
 */
export function costSummary(p: Property) {
  const rows = COSTS.filter(([k]) => !(k === 'cost_internet' && p.internet === 'none')).map(([k, label]) => {
    const v = p[k] == null ? null : Number(p[k]);
    return { k, label, v, inc: v === 0 || (k === 'cost_water' && p.water === 'included') };
  });
  const extra = rows.reduce((a, r) => a + (!r.inc && r.v ? r.v : 0), 0);
  const missing = rows.filter(r => !r.inc && r.v == null).map(r => r.label.toLowerCase());
  return { rows, extra, missing, total: Number(p.price_month) + extra, entry: Number(p.price_month) + Number(p.deposit || 0) };
}
export const needsConfirm =(p: Pick<Property, 'last_confirmed_at' | 'status'>) => p.status === 'published' && daysSinceConfirm(p) >= CONFIRM_DAYS;
export const GARAGE: Record<string, string> = { none: 'Sin garaje', car: 'Garaje para auto', motorcycle: 'Garaje para moto', both: 'Garaje auto y moto' };
export const INTERNET: Record<string, string> = { none: 'Sin internet', own: 'Internet propio', shared: 'Internet compartido' };
export const WATER: Record<string, string> = { own: 'Agua propia', shared: 'Agua compartida', included: 'Agua incluida' };
export const GENDER: Record<string, string> = { any: 'Mixto', women: 'Solo mujeres', men: 'Solo varones' };
export const TRANSPORT: Record<string, string> = { bus: 'Bus', minibus: 'Micro / minibús', train: 'Tren / teleférico', bike: 'Ciclovía', other: 'Otro' };

/** Colores por filtro (igual que en el prototipo) */
export const FC: Record<string, CSSProperties> = {
  garage: { ['--c' as any]: '#3D5A80', ['--ct' as any]: 'var(--tint-navy)' },
  pets: { ['--c' as any]: '#C2431D', ['--ct' as any]: 'var(--tint-terra)' },
  internet: { ['--c' as any]: '#7B61C9', ['--ct' as any]: 'var(--tint-lila)' },
  water: { ['--c' as any]: '#2A9D8F', ['--ct' as any]: 'var(--tint-teal)' },
  transport: { ['--c' as any]: '#B7791F', ['--ct' as any]: 'var(--tint-sun)' },
  furnished: { ['--c' as any]: '#3D5A80', ['--ct' as any]: 'var(--tint-navy)' },
  bathroom: { ['--c' as any]: '#2A9D8F', ['--ct' as any]: 'var(--tint-teal)' },
};

export const money = (n: number | string | null | undefined) => `Bs ${Number(n || 0).toLocaleString('es-BO', { maximumFractionDigits: 0 })}`;
export const dist = (m?: number | null) => m == null ? '' : m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`;
export const walk = (m?: number | null) => m == null ? '' : `${Math.max(1, Math.round(m / 80))} min a pie`;
export const b = (x: any) => x === true || x === 1 || x === '1';

/* ---------- Avisos y confirmaciones en ventanas modales ---------- */
type Kind = 'ok' | 'error' | 'warn';
type Dlg =
  | { id: number; type: 'alert'; kind: Kind; title: string; message: string }
  | { id: number; type: 'confirm'; title: string; message: string; ok: string; danger?: boolean; resolve: (v: boolean) => void }
  | { id: number; type: 'prompt'; title: string; message: string; ok: string; placeholder?: string; resolve: (v: string | null) => void };
let push: (d: Dlg) => void = () => {};
let seq = 0;
const WARN = /^(No |Máximo|Ingresa|Los favoritos|Marca|Tu navegador|Puedes consultar|Revisa|Escribe|Sube)/;

/** Aviso modal. Los de éxito se cierran solos; los de error esperan a que se pulse "Entendido". */
export const toast = (message: string, kind?: Kind) =>
  push({ id: ++seq, type: 'alert', kind: kind || (WARN.test(message) ? 'warn' : 'ok'), title: '', message });
export const toastError = (message: string) => toast(message, 'error');
export const confirmDialog = (o: { title: string; message?: string; ok?: string; danger?: boolean }) =>
  new Promise<boolean>(resolve => push({ id: ++seq, type: 'confirm', title: o.title, message: o.message || '', ok: o.ok || 'Confirmar', danger: o.danger, resolve }));
export const promptDialog = (o: { title: string; message?: string; ok?: string; placeholder?: string }) =>
  new Promise<string | null>(resolve => push({ id: ++seq, type: 'prompt', title: o.title, message: o.message || '', ok: o.ok || 'Aceptar', placeholder: o.placeholder, resolve }));

const KIND: Record<Kind, { icon: string; title: string }> = {
  ok: { icon: 'check', title: 'Listo' }, warn: { icon: 'bell', title: 'Atención' }, error: { icon: 'x', title: 'No se pudo completar' },
};

export function Toaster() {
  const [q, setQ] = useState<Dlg[]>([]);
  const [val, setVal] = useState('');
  useEffect(() => { push = d => setQ(x => d.type === 'alert' ? [...x.filter(y => y.type !== 'alert'), d] : [...x, d]); }, []);
  const cur = q[0];
  const close = () => setQ(x => x.slice(1));
  useEffect(() => {
    setVal('');
    if (cur?.type === 'alert' && cur.kind === 'ok') { const t = setTimeout(close, 2200); return () => clearTimeout(t); }
  }, [cur?.id]); // eslint-disable-line
  useEffect(() => {
    if (!cur) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') cancel(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }); // eslint-disable-line
  if (!cur) return null;
  const cancel = () => { if (cur.type === 'confirm') cur.resolve(false); if (cur.type === 'prompt') cur.resolve(null); close(); };
  const accept = () => { if (cur.type === 'confirm') cur.resolve(true); if (cur.type === 'prompt') { if (!val.trim()) return; cur.resolve(val.trim()); } close(); };
  const kind: Kind = cur.type === 'alert' ? cur.kind : cur.type === 'confirm' && cur.danger ? 'error' : 'warn';
  const icon = cur.type === 'alert' ? KIND[cur.kind].icon : cur.type === 'prompt' ? 'chat' : cur.danger ? 'x' : 'bell';
  return (
    <div className="mdback" onClick={cur.type === 'alert' ? close : undefined}>
      <div className={`mdl md-${kind}`} role={cur.type === 'alert' ? 'alertdialog' : 'dialog'} aria-modal="true" onClick={e => e.stopPropagation()} key={cur.id}>
        <span className="mdi"><Icon n={icon} s={26} w={2.2} /></span>
        <h3>{cur.title || (cur.type === 'alert' ? KIND[cur.kind].title : '')}</h3>
        {cur.message && <p>{cur.message}</p>}
        {cur.type === 'prompt' && <textarea className="in" rows={3} autoFocus placeholder={cur.placeholder} value={val} onChange={e => setVal(e.target.value)} />}
        <div className="mdacts">
          {cur.type === 'alert' ? <button className="btn" type="button" autoFocus onClick={close}>Entendido</button> : <>
            <button className="btn ghost" type="button" onClick={cancel}>Cancelar</button>
            <button className={`btn${cur.type === 'confirm' && cur.danger ? ' danger solid' : ''}`} type="button" autoFocus={cur.type === 'confirm'} disabled={cur.type === 'prompt' && !val.trim()} onClick={accept}>{cur.ok}</button>
          </>}
        </div>
        {cur.type === 'alert' && cur.kind === 'ok' && <i className="mdbar" />}
      </div>
    </div>
  );
}

export function Empty({ icon = 'search', children }: { icon?: string; children: ReactNode }) {
  return <div className="empty"><Icon n={icon} s={36} />{children}</div>;
}

export function Tags({ p }: { p: Property }) {
  return (
    <div className="tags">
      {p.garage !== 'none' && <span className="tag" style={FC.garage}><Icon n="car" s={15} />Garaje</span>}
      {b(p.pets_allowed) && <span className="tag" style={FC.pets}><Icon n="paw" s={15} />Mascotas</span>}
      {p.internet !== 'none' && <span className="tag" style={FC.internet}><Icon n="wifi" s={15} />{p.internet === 'shared' ? 'Internet comp.' : 'Internet'}</span>}
      {p.water === 'shared' && <span className="tag" style={FC.water}><Icon n="drop" s={15} />Agua comp.</span>}
      {p.transport?.length > 0 && <span className="tag" style={FC.transport}><Icon n="bus" s={15} />Transporte</span>}
    </div>
  );
}
