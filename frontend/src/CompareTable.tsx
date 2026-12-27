import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api, type Property, type University } from './api';
import { MAX_CMP, useCompare } from './compare';
import { Cover, GARAGE, INTERNET, Icon, TYPE, WATER, availableFrom, b, costSummary, dist, money, walk } from './ui';
import { KIND } from './pages/Transporte';

/** Universidad elegida en la búsqueda: la distancia se calcula hacia ella (igual que la ficha). */
export async function savedUni(): Promise<University | null> {
  let saved: any = null; try { saved = JSON.parse(sessionStorage.getItem('mc_uni') || 'null')?.v; } catch { /* */ }
  if (typeof saved !== 'number') return null;
  return (await api<University[]>('/universities').catch(() => [])).find(x => x.id === saved) || null;
}

/** Parámetros del comparador en la API: distancia y trayecto hacia la universidad elegida. */
export const uniQs = (u: University | null) => u ? `&lat=${u.lat}&lng=${u.lng}&uni=${u.id}` : '';

type Row = { label: string; cell: (p: Property) => ReactNode; key: (p: Property) => unknown; best?: (p: Property) => boolean };

const fare = (n: number) => `Bs ${n.toLocaleString('es-BO', { maximumFractionDigits: 2 })}`;

/** Cómo llegar a la universidad desde la zona pública del inmueble (el planificador no conoce la dirección exacta). */
function CommuteCell({ p, uni }: { p: Property; uni?: University | null }) {
  const c = p.commute;
  if (!c) return <>—</>;
  if (c.kind === 'walk') return <><b>{c.minutes} min a pie</b><div className="note">unos {dist(c.walk_m)} caminando</div></>;
  if (c.kind === 'none') return <><span className="no">Sin ruta en trufi o micro</span><div className="note">{dist(c.walk_m)} en línea recta</div></>;
  const ruta = uni ? `/transporte?${new URLSearchParams({ olat: String(p.public_lat), olng: String(p.public_lng), on: p.public_zone || p.title, dlat: String(uni.lat), dlng: String(uni.lng), dn: uni.name })}` : null;
  return <>
    <b>≈ {c.minutes} min</b>
    <div className="cmplines">{c.legs.map((l, i) => <span key={i} className="trchip" style={{ ['--c' as any]: (KIND[l.kind] || KIND.bus).color }} title={l.name}><small>{(KIND[l.kind] || KIND.bus).label}</small>{l.ref}</span>)}</div>
    <div className="note">{c.legs.length > 1 ? `${c.legs.length - 1} transbordo${c.legs.length > 2 ? 's' : ''}` : 'Directo'} · {dist(c.walk_m)} a pie{c.fare != null ? ` · pasaje ${fare(c.fare)}` : ''}</div>
    {ruta && <Link className="note" to={ruta}>Ver la ruta en el mapa</Link>}
  </>;
}

/** Tabla lado a lado. En verde, el mejor valor de cada fila; `current` marca la columna del inmueble que se está viendo. */
export function CompareTable({ list, uni, current, onRemove, onlyDiff }: {
  list: Property[]; uni?: University | null; current?: number; onRemove?: (id: number) => void; onlyDiff?: boolean;
}) {
  const min = (f: (p: Property) => number | null | undefined) => {
    const v = list.map(f).filter((x): x is number => x != null);
    return v.length > 1 && new Set(v).size > 1 ? Math.min(...v) : null;
  };
  const best = {
    price: min(p => Number(p.price_month)), total: min(p => costSummary(p).total), entry: min(p => costSummary(p).entry), dist: min(p => p.distance_m),
    commute: min(p => p.commute && p.commute.kind !== 'none' ? p.commute.minutes : null),
  };
  const yes = (v: boolean, si: string, no: string) => <span className={v ? 'yes' : 'no'}>{v ? si : no}</span>;
  const rows: Row[] = [
    { label: 'Alquiler mensual', cell: p => <b>{money(p.price_month)}</b>, key: p => Number(p.price_month), best: p => Number(p.price_month) === best.price },
    // Con gastos sin informar el total es menor que el real: se avisa cuáles faltan
    { label: 'Costo mensual estimado', cell: p => { const c = costSummary(p); return <>{money(c.total)}{c.missing.length > 0 && <div className="note warn"><Icon n="bell" s={12} /> Faltan: {c.missing.join(', ')}</div>}</>; }, key: p => costSummary(p).total, best: p => costSummary(p).total === best.total },
    { label: 'Para entrar (1.er mes + garantía)', cell: p => money(costSummary(p).entry), key: p => costSummary(p).entry, best: p => costSummary(p).entry === best.entry },
    { label: 'Garantía', cell: p => p.deposit ? money(p.deposit) : 'No pide', key: p => Number(p.deposit || 0) },
    { label: uni ? `Distancia a ${uni.name}` : 'Distancia', cell: p => p.distance_m != null ? <>{dist(p.distance_m)}<div className="note">{walk(p.distance_m)}</div></> : '—', key: p => p.distance_m != null ? dist(p.distance_m) : '', best: p => p.distance_m != null && p.distance_m === best.dist },
    { label: uni ? `Trayecto a ${uni.name}` : 'Trayecto', cell: p => <CommuteCell p={p} uni={uni} />,
      key: p => p.commute ? `${p.commute.kind}|${p.commute.minutes}|${p.commute.legs.map(l => l.ref).join('>')}` : '',
      best: p => !!p.commute && p.commute.kind !== 'none' && p.commute.minutes === best.commute },
    { label: 'Zona', cell: p => [p.public_zone, p.city].filter(Boolean).join(', '), key: p => [p.public_zone, p.city].filter(Boolean).join(', ') },
    { label: 'Tipo', cell: p => TYPE[p.type], key: p => p.type },
    { label: 'Baño', cell: p => yes(b(p.private_bathroom), 'Privado', 'Compartido'), key: p => b(p.private_bathroom) },
    { label: 'Internet', cell: p => INTERNET[p.internet], key: p => p.internet },
    { label: 'Agua', cell: p => WATER[p.water], key: p => p.water },
    { label: 'Mascotas', cell: p => yes(b(p.pets_allowed), 'Acepta', 'No'), key: p => b(p.pets_allowed) },
    { label: 'Garaje', cell: p => GARAGE[p.garage], key: p => p.garage },
    { label: 'Amoblado', cell: p => yes(b(p.furnished), 'Sí', 'No'), key: p => b(p.furnished) },
    { label: 'Transporte cercano', cell: p => {
      const n = p.transit_lines || 0, own = p.transport?.length || 0;
      return n || own ? <>{n ? `${n} ${n === 1 ? 'línea' : 'líneas'} a menos de 350 m` : ''}{own ? <div className="note">{p.transport.map(t => t.name).join(', ')}</div> : null}</> : <span className="no">Sin datos</span>;
    }, key: p => `${p.transit_lines || 0}|${(p.transport || []).map(t => t.name).join(',')}` },
    { label: 'Contrato mínimo', cell: p => `${p.min_months} ${p.min_months === 1 ? 'mes' : 'meses'}`, key: p => p.min_months },
    { label: 'Disponible', cell: p => availableFrom(p)?.replace('Disponible desde', 'Desde') || 'Ya', key: p => availableFrom(p) || '' },
  ];
  const useful = rows.filter(r => (!r.label.startsWith('Distancia') || list.some(p => p.distance_m != null))
    && (!r.label.startsWith('Trayecto') || list.some(p => p.commute)));
  const shown = onlyDiff && list.length > 1 ? useful.filter(r => new Set(list.map(p => String(r.key(p)))).size > 1) : useful;
  const col = (p: Property) => p.id === current ? ' cur' : '';
  return <div className="tscroll"><table className="t cmp">
    <thead><tr><th />{list.map(p => (
      <th key={p.id} scope="col" className={col(p).trim()}>
        {p.id === current && <span className="curtag">Estás viendo este</span>}
        <Link to={`/inmueble/${p.id}`} className="cph"><Cover p={p} /></Link>
        <Link to={`/inmueble/${p.id}`}><b>{p.title}</b></Link>
        {onRemove && p.id !== current && <button type="button" className="btn sm ghost" onClick={() => onRemove(p.id)}><Icon n="x" s={14} />Quitar</button>}
      </th>))}</tr></thead>
    <tbody>
      {shown.map(r => <tr key={r.label}><th scope="row">{r.label}</th>{list.map(p => <td key={p.id} className={(r.best?.(p) ? 'best' : '') + col(p)}>{r.cell(p)}</td>)}</tr>)}
      {shown.length === 0 && <tr><td colSpan={list.length + 1} className="muted">Estos lugares coinciden en todo lo que comparamos.</td></tr>}
    </tbody>
  </table></div>;
}

/** Sección de la ficha: compara este inmueble con los que el visitante eligió y le sugiere otros cercanos para sumar con un toque. */
export function CompareSection({ p }: { p: Property }) {
  const { ids, toggle, remove, keep } = useCompare();
  const others = ids.filter(x => x !== p.id).slice(0, MAX_CMP - 1);
  const key = others.join(',');
  const [items, setItems] = useState<Property[]>([]);
  const [near, setNear] = useState<Property[]>([]);
  const [uni, setUni] = useState<University | null>(null);
  const [onlyDiff, setOnlyDiff] = useState(false);

  useEffect(() => {
    let alive = true;
    api<Property[]>(`/properties?lat=${p.public_lat}&lng=${p.public_lng}&radius=5000&sort=dist`)
      .then(r => { if (alive) setNear(r.filter(x => x.id !== p.id)); }).catch(() => { /* sin sugerencias */ });
    return () => { alive = false; };
  }, [p.id]); // eslint-disable-line
  useEffect(() => {
    if (!others.length) { setItems([]); return; }
    let alive = true;
    (async () => {
      const u = await savedUni();
      // Este inmueble también va en el pedido para traer su trayecto a la universidad
      const r = await api<Property[]>(`/properties/compare?ids=${[p.id, ...others].join(',')}${uniQs(u)}`);
      if (!alive) return;
      setUni(u); setItems(r);
      const rest = r.filter(x => x.id !== p.id);
      if (rest.length < others.length) keep([...rest.map(x => x.id), p.id]); // los que ya no están publicados salen
    })().catch(() => { if (alive) setItems([]); });
    return () => { alive = false; };
  }, [key]); // eslint-disable-line

  const mine = items.find(x => x.id === p.id);
  const list = [mine?.commute ? { ...p, commute: mine.commute } : p, ...items.filter(x => others.includes(x.id))];
  // Primero los más parecidos en precio; se ofrecen los que aún no están en la tabla
  const sug = near.filter(x => !others.includes(x.id))
    .sort((a, c) => Math.abs(Number(a.price_month) - Number(p.price_month)) - Math.abs(Number(c.price_month) - Number(p.price_month))).slice(0, 6);
  const full = others.length >= MAX_CMP - 1;
  if (list.length === 1 && sug.length === 0) return null;

  return <section className="cmpsec" id="comparar">
    <div className="cmphead">
      <div>
        <h2>Compáralo con otros lugares</h2>
        <p className="muted">{list.length > 1 ? 'En verde, el mejor valor de cada fila.' : 'Elige uno o más lugares de abajo y los verás lado a lado con este, sin salir de la página.'}</p>
      </div>
      {list.length > 1 && <label className="chk"><input type="checkbox" checked={onlyDiff} onChange={e => setOnlyDiff(e.target.checked)} />Mostrar solo las diferencias</label>}
    </div>
    {list.length > 1 && <CompareTable list={list} uni={uni} current={p.id} onRemove={remove} onlyDiff={onlyDiff} />}
    {sug.length > 0 && <>
      <h3>{list.length > 1 ? (full ? `Ya tienes ${MAX_CMP} lugares en la tabla. Quita uno para sumar otro.` : 'Suma otro lugar a la comparación') : 'Lugares cercanos para comparar'}</h3>
      <div className="cmpsug">{sug.map(x => {
        const d = Number(x.price_month) - Number(p.price_month);
        return <button key={x.id} type="button" className="sugc" disabled={full} onClick={() => toggle(x)} aria-label={`Comparar con ${x.title}`}>
          <span className="cph"><Cover p={x} /></span>
          <span className="sugt"><b>{x.title}</b>
            <span>{money(x.price_month)}<em className={d < 0 ? 'less' : d > 0 ? 'more' : ''}>{d === 0 ? 'mismo precio' : `${money(Math.abs(d))} ${d < 0 ? 'menos' : 'más'}`}</em></span>
            <span className="muted">{[TYPE[x.type], x.public_zone].filter(Boolean).join(' · ')}</span></span>
          <span className="sugadd"><Icon n="plus" s={15} />Comparar</span>
        </button>;
      })}</div>
    </>}
  </section>;
}
