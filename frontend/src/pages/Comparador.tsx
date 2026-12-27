import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type Property, type University } from '../api';
import { useAuth } from '../auth';
import { useCompare } from '../compare';
import { consultarEstos } from '../inquiry';
import { CompareTable, savedUni, uniQs } from '../CompareTable';
import { Empty, Icon, toastError } from '../ui';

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
      // Distancia y trayecto en trufi/micro a la universidad elegida en la búsqueda (igual que la ficha)
      const u = await savedUni();
      const r = await api<Property[]>(`/properties/compare?ids=${key}${uniQs(u)}`);
      if (!alive) return;
      setUni(u); setItems(r);
      // Los que ya no están publicados salen del comparador
      if (r.length < ids.length) { setGone(ids.length - r.length); keep(r.map(p => p.id)); }
    })().catch(e => { if (alive) { toastError(e.message); setItems([]); } });
    return () => { alive = false; };
  }, [key]); // eslint-disable-line

  const list = (items || []).filter(p => ids.includes(p.id));
  const canAsk = !user || user.role === 'student';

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
        <CompareTable list={list} uni={uni} onRemove={remove} />
      )}
    </div>
  );
}
