import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api, type Property, type University } from '../api';
import { useAuth } from '../auth';
import { useCompare } from '../compare';
import { consultarEstos } from '../inquiry';
import { Cover, Empty, GARAGE, INTERNET, Icon, TYPE, WATER, availableFrom, b, costSummary, dist, money, toastError, walk } from '../ui';

/** Comparar hasta 4 inmuebles lado a lado (la lista se guarda en el navegador). */
export default function Comparador() {
  const { user } = useAuth();
  const { ids, remove, keep, clear } = useCompare();
  const [items, setItems] = useState<Property[] | null>(null);
  const [uni, setUni] = useState<University | null>(null);
  const [gone, setGone] = useState(0);
  const key = ids.join(',');

  useEffect(() => {
    if (!ids.length) { setItems([]); return; }
    let alive = true;
    (async () => {
      // Distancia a la universidad elegida en la búsqueda (igual que la ficha)
      let saved: any = null; try { saved = JSON.parse(sessionStorage.getItem('mc_uni') || 'null')?.v; } catch { /* */ }
      let u: University | null = null;
      if (typeof saved === 'number') u = (await api<University[]>('/universities').catch(() => [])).find(x => x.id === saved) || null;
      const r = await api<Property[]>(`/properties/compare?ids=${key}${u ? `&lat=${u.lat}&lng=${u.lng}` : ''}`);
      if (!alive) return;
      setUni(u); setItems(r);
      // Los que ya no están publicados salen del comparador
      if (r.length < ids.length) { setGone(ids.length - r.length); keep(r.map(p => p.id)); }
    })().catch(e => { if (alive) { toastError(e.message); setItems([]); } });
    return () => { alive = false; };
  }, [key]); // eslint-disable-line

  const list = (items || []).filter(p => ids.includes(p.id));
  const min = (f: (p: Property) => number | null | undefined) => {
    const v = list.map(f).filter((x): x is number => x != null);
    return v.length > 1 ? Math.min(...v) : null;
  };
  const best = { price: min(p => Number(p.price_month)), total: min(p => costSummary(p).total), entry: min(p => costSummary(p).entry), dist: min(p => p.distance_m) };
  const canAsk = !user || user.role === 'student';

  const row = (label: string, cell: (p: Property) => ReactNode, isBest?: (p: Property) => boolean) => (
    <tr><th scope="row">{label}</th>{list.map(p => <td key={p.id} className={isBest?.(p) ? 'best' : ''}>{cell(p)}</td>)}</tr>
  );
  const yes = (v: boolean, si: string, no: string) => <span className={v ? 'yes' : 'no'}>{v ? si : no}</span>;

  return (
    <div className="page">
      <Link className="back" to="/"><Icon n="left" s={16} />Volver a la búsqueda</Link>
      <div className="ohead">
        <div>
          <span className="kicker"><Icon n="cols" s={14} />Comparador</span>
          <h1>Compara antes de decidir</h1>
          <p className="muted">Elige hasta 4 lugares con el botón <b>Comparar</b> y míralos lado a lado. En verde, el mejor valor de cada fila.</p>
        </div>
        {list.length > 0 && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {canAsk && <button className="btn" type="button" onClick={() => consultarEstos(list)}><Icon n="chat" s={18} />Consultar a {list.length === 1 ? 'este propietario' : `estos ${list.length}`}</button>}
          <button className="btn ghost" type="button" onClick={clear}>Vaciar</button>
        </div>}
      </div>
      {gone > 0 && <div className="alert warn">{gone === 1 ? 'Un inmueble ya no está publicado y' : `${gone} inmuebles ya no están publicados y`} lo quitamos del comparador.</div>}
      {items == null ? <p className="muted">Cargando…</p> : list.length === 0 ? (
        <Empty icon="cols">Todavía no elegiste lugares para comparar.<Link className="btn" to="/">Buscar cuartos</Link></Empty>
      ) : (
        <div className="tscroll"><table className="t cmp">
          <thead><tr><th />{list.map(p => (
            <th key={p.id} scope="col">
              <Link to={`/inmueble/${p.id}`} className="cph"><Cover p={p} /></Link>
              <Link to={`/inmueble/${p.id}`}><b>{p.title}</b></Link>
              <button type="button" className="btn sm ghost" onClick={() => remove(p.id)}><Icon n="x" s={14} />Quitar</button>
            </th>))}</tr></thead>
          <tbody>
            {row('Alquiler mensual', p => <b>{money(p.price_month)}</b>, p => Number(p.price_month) === best.price)}
            {row('Costo mensual estimado', p => { const c = costSummary(p); return <>{money(c.total)}{c.missing.length > 0 && <div className="note">sin {c.missing.join(', ')}</div>}</>; }, p => costSummary(p).total === best.total)}
            {row('Para entrar (1.er mes + garantía)', p => money(costSummary(p).entry), p => costSummary(p).entry === best.entry)}
            {row('Garantía', p => p.deposit ? money(p.deposit) : 'No pide')}
            {row(uni ? `Distancia a ${uni.name}` : 'Distancia', p => p.distance_m != null ? <>{dist(p.distance_m)}<div className="note">{walk(p.distance_m)}</div></> : '—', p => p.distance_m != null && p.distance_m === best.dist)}
            {row('Zona', p => [p.public_zone, p.city].filter(Boolean).join(', '))}
            {row('Tipo', p => TYPE[p.type])}
            {row('Baño', p => yes(b(p.private_bathroom), 'Privado', 'Compartido'))}
            {row('Internet', p => INTERNET[p.internet])}
            {row('Agua', p => WATER[p.water])}
            {row('Mascotas', p => yes(b(p.pets_allowed), 'Acepta', 'No'))}
            {row('Garaje', p => GARAGE[p.garage])}
            {row('Amoblado', p => yes(b(p.furnished), 'Sí', 'No'))}
            {row('Transporte cercano', p => {
              const n = p.transit_lines || 0, own = p.transport?.length || 0;
              return n || own ? <>{n ? `${n} ${n === 1 ? 'línea' : 'líneas'} a menos de 350 m` : ''}{own ? <div className="note">{p.transport.map(t => t.name).join(', ')}</div> : null}</> : <span className="no">Sin datos</span>;
            })}
            {row('Contrato mínimo', p => `${p.min_months} ${p.min_months === 1 ? 'mes' : 'meses'}`)}
            {row('Disponible', p => availableFrom(p)?.replace('Disponible desde', 'Desde') || 'Ya')}
          </tbody>
        </table></div>
      )}
    </div>
  );
}
