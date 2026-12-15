import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useParams } from 'react-router-dom';
import { MapContainer, Marker, Circle } from 'react-leaflet';
import { api, type Property } from '../api';
import { useAuth } from '../auth';
import { BaseLayers, pinIcon } from '../MapView';
import { useFavorites } from './Home';
import { Cover, FC, GARAGE, GENDER, INTERNET, Icon, STATUS, TRANSPORT, TYPE, WATER, WaIcon, b, dist, money, toast, walk, toastError } from '../ui';
import { SelectToggle } from '../inquiry';
import { LineasCerca } from './Transporte';

export default function Ficha() {
  const { id } = useParams();
  const { user } = useAuth();
  const [p, setP] = useState<Property | null>(null);
  const [err, setErr] = useState('');
  const [lb, setLb] = useState<number | null>(null);
  const { favs, toggle } = useFavorites();

  useEffect(() => {
    let uni: any = null;
    try { const v = JSON.parse(sessionStorage.getItem('mc_uni') || 'null')?.v; uni = v; } catch { /* */ }
    const load = async () => {
      let qs = '';
      if (typeof uni === 'number') {
        const us = await api<any[]>('/universities').catch(() => []);
        const u = us.find(x => x.id === uni); if (u) qs = `?lat=${u.lat}&lng=${u.lng}`;
      }
      setP(await api<Property>(`/properties/${id}${qs}`));
    };
    load().catch(e => setErr(e.message));
    window.scrollTo(0, 0);
  }, [id]);

  useEffect(() => { document.body.classList.toggle('hasWa', !!p); return () => document.body.classList.remove('hasWa'); }, [p]);

  if (err) return <div className="page"><Link className="back" to="/"><Icon n="left" s={16} />Volver</Link><div className="err">{err}</div></div>;
  if (!p) return <p className="muted" style={{ padding: 40 }}>Cargando…</p>;

  const contact = async () => {
    const w = window.open('', '_blank');
    try { const r = await api<{ url: string }>(`/properties/${p.id}/contact`, { method: 'POST' }); if (w) w.location.href = r.url; else location.href = r.url; }
    catch (e: any) { w?.close(); toastError(e.message); }
  };
  const share = async () => {
    const url = location.href;
    if (navigator.share) navigator.share({ title: p.title, url }).catch(() => {});
    else { await navigator.clipboard.writeText(url).catch(() => {}); toast('Enlace copiado'); }
  };
  const photos = p.photos || [];
  const published = p.status === 'published';

  return (
    <div className="page">
      <Link className="back" to="/"><Icon n="left" s={16} />Volver a la búsqueda</Link>
      {!published && <div className="err">Esta publicación está <b>{STATUS[p.status]}</b>{p.reject_reason ? `: ${p.reject_reason}` : ''}. Solo tú (o el administrador) la ves.</div>}
      <div className="gal">
        {[0, 1, 2].map(i => (
          <div key={i} onClick={() => photos[i] && setLb(i)}>
            <Cover p={p} i={i} />
            {i === 2 && photos.length > 3 && <span className="more">+{photos.length - 3} fotos</span>}
          </div>
        ))}
      </div>
      <div className="ficha">
        <div className="main">
          <span className="kicker"><Icon n="home" s={16} />{TYPE[p.type]} · {p.city}</span>
          <h1 style={{ fontSize: 'clamp(24px,2.8vw,34px)' }}>{p.title}</h1>
          <div className="meta"><span><Icon n="pin" s={15} />{p.address} (ubicación aproximada)</span><span><Icon n="eye" s={15} />{p.views} vistas</span></div>
          <div className="facts">
            <div className="fact" style={FC.water}><span>Distancia</span><b>{p.distance_m != null ? dist(p.distance_m) : '—'}</b><span>{walk(p.distance_m)}</span></div>
            <div className="fact" style={FC.pets}><span>Garantía</span><b>{p.deposit ? money(p.deposit) : 'No pide'}</b></div>
            <div className="fact" style={FC.internet}><span>Contrato mínimo</span><b>{p.min_months} {p.min_months === 1 ? 'mes' : 'meses'}</b></div>
          </div>
          {p.description && <p style={{ margin: 0, whiteSpace: 'pre-line' }}>{p.description}</p>}
          <h2 style={{ fontSize: 19 }}>Lo que necesitas saber</h2>
          <div className="feat">
            <div className={`fbox${p.garage === 'none' ? ' off' : ''}`} style={FC.garage}><span className="dot"><Icon n="car" /></span><div><b>{GARAGE[p.garage]}</b></div></div>
            <div className={`fbox${b(p.pets_allowed) ? '' : ' off'}`} style={FC.pets}><span className="dot"><Icon n="paw" /></span><div><b>{b(p.pets_allowed) ? 'Acepta mascotas' : 'Sin mascotas'}</b></div></div>
            <div className={`fbox${p.internet === 'none' ? ' off' : ''}`} style={FC.internet}><span className="dot"><Icon n="wifi" /></span><div><b>{INTERNET[p.internet]}</b></div></div>
            <div className="fbox" style={FC.water}><span className="dot"><Icon n="drop" /></span><div><b>{WATER[p.water]}</b></div></div>
            <div className={`fbox${b(p.furnished) ? '' : ' off'}`} style={FC.furnished}><span className="dot"><Icon n="sofa" /></span><div><b>{b(p.furnished) ? 'Amoblado' : 'Sin amoblar'}</b></div></div>
            <div className={`fbox${b(p.private_bathroom) ? '' : ' off'}`} style={FC.bathroom}><span className="dot"><Icon n="bath" /></span><div><b>{b(p.private_bathroom) ? 'Baño privado' : 'Baño compartido'}</b></div></div>
          </div>
          <h2 style={{ fontSize: 19 }}>Transporte cercano</h2>
          {p.transit_near && <LineasCerca lines={p.transit_near} lat={p.public_lat} lng={p.public_lng} title={p.title} />}
          {p.transport?.length > 0 && <div className="feat">{p.transport.map((t, i) => <div key={i} className="fbox" style={FC.transport}><span className="dot"><Icon n="bus" /></span><div><b>{t.name}</b><span className="muted">{TRANSPORT[t.kind]}{t.distance_m != null ? ` · a ${dist(t.distance_m)}` : ''}</span></div></div>)}</div>}
          {p.amenities?.length > 0 && <>
            <h2 style={{ fontSize: 19 }}>Comodidades</h2>
            <div className="tags">{p.amenities.map(a => <span key={a.id} className="tag" style={FC.furnished}><Icon n={a.icon || 'check'} s={15} />{a.name}</span>)}</div>
          </>}
          <h2 style={{ fontSize: 19 }}>Condiciones</h2>
          <div className="cond">
            <div><span>Alquiler mensual</span><b>{money(p.price_month)}</b></div>
            <div><span>Garantía</span><b>{p.deposit ? money(p.deposit) : 'No pide'}</b></div>
            <div><span>Contrato mínimo</span><b>{p.min_months} meses</b></div>
            <div><span>Para</span><b>{GENDER[p.gender_policy]}</b></div>
          </div>
          {p.rules && <div className="box"><b>Reglas de la casa</b><p style={{ margin: '8px 0 0', whiteSpace: 'pre-line' }}>{p.rules}</p></div>}
          <h2 style={{ fontSize: 19 }}>Ubicación aproximada</h2>
          <div className="pinmap">
            <MapContainer center={[p.public_lat, p.public_lng]} zoom={15} scrollWheelZoom={false} style={{ height: '100%' }}>
              <BaseLayers />
              <Circle center={[p.public_lat, p.public_lng]} radius={250} pathOptions={{ color: '#E4572E', fillOpacity: .12 }} />
              <Marker position={[p.public_lat, p.public_lng]} icon={pinIcon(money(p.price_month))} />
            </MapContainer>
          </div>
          <p className="note">Por seguridad mostramos una zona aproximada. El propietario te dará la dirección exacta.</p>
        </div>
        <aside className="side">
          <div className="big">{money(p.price_month)}<span className="muted" style={{ fontSize: 16, fontWeight: 600 }}> /mes</span></div>
          <div className="owner"><span className="av">{(p.owner_name || 'P')[0]}</span><div><b>{p.owner_name || 'Propietario'}</b><div className="note">Propietario · responde por WhatsApp</div></div></div>
          {published && <button className="btn wa" type="button" onClick={contact}><WaIcon />Escribir por WhatsApp</button>}
          {published && <SelectToggle p={p} big />}
          <div style={{ display: 'flex', gap: 8 }}>
            {user?.role !== 'owner' && user?.role !== 'admin' && <button className="btn ghost" style={{ flex: 1 }} type="button" onClick={() => toggle(p)} aria-pressed={favs.has(p.id)}><Icon n="heart" />{favs.has(p.id) ? 'Guardado' : 'Guardar'}</button>}
            <button className="btn ghost" style={{ flex: 1 }} type="button" onClick={share}>Compartir</button>
          </div>
          <p className="note">Consejo: visita el lugar antes de pagar y nunca envíes dinero por adelantado sin conocer al propietario.</p>
        </aside>
      </div>
      {published && <div className="waBar"><div><b>{money(p.price_month)}</b><div className="note">/mes</div></div><button className="btn wa" type="button" onClick={contact}><WaIcon />WhatsApp</button></div>}
      {lb != null && photos.length > 0 && <Visor photos={photos} i={lb} setI={setLb} title={p.title} />}
    </div>
  );
}

/** Visor de fotos: ventana centrada (no ocupa toda la pantalla), con miniaturas y teclado. */
function Visor({ photos, i, setI, title }: { photos: { url: string }[]; i: number; setI: (n: number | null) => void; title: string }) {
  const n = photos.length;
  const go = (k: number) => setI((k + n) % n);
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setI(null); if (e.key === 'ArrowRight') go(i + 1); if (e.key === 'ArrowLeft') go(i - 1); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [i]); // eslint-disable-line
  useEffect(() => { strip.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); }, [i]);
  return createPortal(
    <div className="visor-bg" onClick={() => setI(null)}>
      <div className="visor" role="dialog" aria-modal="true" aria-label={`Fotos de ${title}`} onClick={e => e.stopPropagation()}>
        <div className="vhead">
          <div><b>{title}</b><span>Foto {i + 1} de {n}</span></div>
          <button type="button" className="vx" aria-label="Cerrar" onClick={() => setI(null)}><Icon n="x" s={18} /></button>
        </div>
        <div className="vstage">
          <img key={i} src={photos[i].url} alt={`Foto ${i + 1}`} />
          {n > 1 && <>
            <button type="button" className="vnav prev" aria-label="Anterior" onClick={() => go(i - 1)}><Icon n="left" s={20} /></button>
            <button type="button" className="vnav next" aria-label="Siguiente" onClick={() => go(i + 1)}><Icon n="right" s={20} /></button>
          </>}
        </div>
        {n > 1 && <div className="vthumbs" ref={strip}>
          {photos.map((ph, k) => <button type="button" key={k} aria-current={k === i} onClick={() => go(k)}><img src={ph.url} alt="" loading="lazy" /></button>)}
        </div>}
      </div>
    </div>, document.body);
}
