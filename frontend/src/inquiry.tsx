import { useEffect, useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, type Property } from './api';
import { useAuth } from './auth';
import { Icon, money, toast, toastError } from './ui';
import { RichEditor, richLength } from './RichText';

/* Lista de inmuebles elegidos para pedir información (máx. 5), guardada en el navegador */
export const MAX_SEL = 5;
type Sel = { id: number; title: string; price_month: number };
const KEY = 'mc_sel';
let cur: Sel[] = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } })();
const subs = new Set<() => void>();
const save = (v: Sel[]) => { cur = v; localStorage.setItem(KEY, JSON.stringify(v)); subs.forEach(f => f()); };

// Abrir la ventana de consulta desde otra pantalla (p. ej. el comparador)
const openers = new Set<() => void>();
// Borrador del mensaje: vive en SelectBar, que nunca se desmonta
const resetters = new Set<() => void>();
/**
 * Vacía la selección y vuelve al mensaje de ejemplo. Se usa al cerrar sesión y tras enviar: en un navegador compartido,
 * el siguiente estudiante no debe ver lo que eligió ni lo que escribió el anterior. La selección de un invitado se mantiene
 * al registrarse (es el flujo «elige y luego crea tu cuenta»).
 */
export function resetConsulta() {
  save([]);
  resetters.forEach(f => f());
}
/** Reemplaza la selección por estos inmuebles (máx. 5) y abre la ventana para enviar la consulta. */
export function consultarEstos(items: Pick<Property, 'id' | 'title' | 'price_month'>[]) {
  save(items.slice(0, MAX_SEL).map(p => ({ id: p.id, title: p.title, price_month: Number(p.price_month) })));
  openers.forEach(f => f());
}

export function useSelection() {
  const sel = useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, () => cur);
  const has = (id: number) => sel.some(x => x.id === id);
  const toggle = (p: Pick<Property, 'id' | 'title' | 'price_month'>) => {
    if (has(p.id)) return save(sel.filter(x => x.id !== p.id));
    if (sel.length >= MAX_SEL) { toast(`Puedes consultar hasta ${MAX_SEL} inmuebles a la vez.`); return; }
    save([...sel, { id: p.id, title: p.title, price_month: Number(p.price_month) }]);
    toast(sel.length + 1 === 1 ? 'Agregado. Elige hasta 5 y pide información a todos juntos.' : `Agregado (${sel.length + 1} de ${MAX_SEL})`);
  };
  return { sel, has, toggle, clear: () => save([]), remove: (id: number) => save(sel.filter(x => x.id !== id)) };
}

export function SelectToggle({ p, big }: { p: Pick<Property, 'id' | 'title' | 'price_month'>; big?: boolean }) {
  const { user } = useAuth();
  const { has, toggle } = useSelection();
  if (user && user.role !== 'student') return null;
  const on = has(p.id);
  return <button type="button" className={`seltog${on ? ' on' : ''}${big ? ' big' : ''}`} aria-pressed={on}
    onClick={e => { e.preventDefault(); e.stopPropagation(); toggle(p); }}>
    <Icon n={on ? 'check' : 'plus'} s={15} />{on ? 'En mi consulta' : 'Consultar'}
  </button>;
}

const MSG0 = '<p>Hola, ¿cómo está? Me interesa su inmueble y quisiera saber si sigue disponible.</p><p>¿Me podría contar qué incluye el precio y cuándo podría visitarlo? ¡Muchas gracias!</p>';

export function SelectBar() {
  const { user } = useAuth();
  const nav = useNavigate();
  const { pathname } = useLocation();
  const { sel, remove, clear } = useSelection();
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState(MSG0);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!sel.length) setOpen(false); }, [sel.length]);
  useEffect(() => { const f = () => setOpen(true); openers.add(f); return () => { openers.delete(f); }; }, []);
  useEffect(() => { const f = () => { setMsg(MSG0); setOpen(false); }; resetters.add(f); return () => { resetters.delete(f); }; }, []);
  // En las pantallas de ingreso y registro la barra solo estorba
  if (!sel.length || (user && user.role !== 'student') || pathname.startsWith('/ingresar')) return null;
  const vaciar = () => { const n = sel.length; clear(); toast(n === 1 ? 'Quitamos el inmueble de tu consulta.' : `Quitamos los ${n} inmuebles de tu consulta.`); };
  const send = async () => {
    if (!user) { toast('Ingresa o crea tu cuenta de estudiante para enviar la consulta.'); nav('/ingresar?modo=registro&rol=student&volver=/mis-consultas'); return; }
    setBusy(true);
    try {
      await api('/student/inquiries', { body: { property_ids: sel.map(s => s.id), message: msg } });
      resetConsulta(); toast('¡Consulta enviada! Te avisaremos aquí apenas te respondan.'); nav('/mis-consultas');
    } catch (e: any) { toastError(e.message); } finally { setBusy(false); }
  };
  return <>
    <div className="selbar" role="region" aria-label="Inmuebles elegidos para consultar">
      <span className="cnt">{sel.length}</span>
      <span className="txt"><b>{sel.length === 1 ? '1 inmueble elegido' : `${sel.length} inmuebles elegidos`}</b><small>Puedes elegir hasta {MAX_SEL} y preguntar a todos a la vez</small></span>
      <button className="btn" type="button" onClick={() => setOpen(true)}><Icon n="chat" s={18} />Pedir información</button>
      <button className="selx" type="button" aria-label="Quitar la selección" title="Quitar la selección" onClick={vaciar}><Icon n="x" s={18} /></button>
    </div>
    {open && <div className="dlgback" onClick={() => setOpen(false)}>
      <div className="dlg" role="dialog" aria-label="Pedir más información" onClick={e => e.stopPropagation()}>
        <div className="dlghead"><h2>Pedir más información</h2><button type="button" className="x" aria-label="Cerrar" onClick={() => setOpen(false)}><Icon n="x" /></button></div>
        <p className="note">Escribe una sola vez: cada propietario recibe tu mensaje y te responde por separado en <b>Mis consultas</b>.</p>
        <ul className="sellist">{sel.map(s => <li key={s.id}><span>{s.title}</span><b>{money(s.price_month)}</b>
          <button type="button" aria-label={`Quitar ${s.title}`} onClick={() => remove(s.id)}><Icon n="x" s={16} /></button></li>)}</ul>
        <button type="button" className="selclear" onClick={vaciar}><Icon n="x" s={14} />{sel.length === 1 ? 'Quitar y no consultar' : 'Quitar todos y no consultar'}</button>
        <div className="f"><span>Tu mensaje</span>
          <RichEditor label="Tu mensaje" placeholder="Saluda y cuenta qué te gustaría saber…" maxLength={1000} minHeight={120} value={msg} onChange={setMsg} /></div>
        <button className="btn" type="button" disabled={busy || richLength(msg) < 5 || richLength(msg) > 1000} onClick={send}><Icon n="send" s={18} />{busy ? 'Enviando…' : `Enviar a ${sel.length === 1 ? '1 propietario' : `${sel.length} propietarios`}`}</button>
      </div>
    </div>}
  </>;
}
