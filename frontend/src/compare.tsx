import { useSyncExternalStore } from 'react';
import type { Property } from './api';
import { Icon, toast } from './ui';

/* Inmuebles elegidos para comparar (máx. 4), guardados en el navegador igual que la selección de "Consultar" */
export const MAX_CMP = 4;
const KEY = 'mc_cmp';
let cur: number[] = (() => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.filter(Number.isInteger).slice(0, MAX_CMP) : []; } catch { return []; } })();
const subs = new Set<() => void>();
const save = (v: number[]) => { cur = v; localStorage.setItem(KEY, JSON.stringify(v)); subs.forEach(f => f()); };

export function useCompare() {
  const ids = useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, () => cur);
  const has = (id: number) => ids.includes(id);
  const toggle = (p: Pick<Property, 'id'>) => {
    if (has(p.id)) return save(ids.filter(x => x !== p.id));
    if (ids.length >= MAX_CMP) { toast(`Puedes comparar hasta ${MAX_CMP} inmuebles. Quita alguno del comparador.`, 'warn'); return; }
    save([...ids, p.id]);
    toast(ids.length + 1 === 1 ? 'Agregado al comparador. Elige otro para verlos lado a lado.' : `Agregado al comparador (${ids.length + 1} de ${MAX_CMP})`);
  };
  return { ids, has, toggle, remove: (id: number) => save(ids.filter(x => x !== id)), keep: (keep: number[]) => save(ids.filter(x => keep.includes(x))), clear: () => save([]) };
}

export function CompareToggle({ p, big }: { p: Pick<Property, 'id'>; big?: boolean }) {
  const { has, toggle } = useCompare();
  const on = has(p.id);
  return <button type="button" className={`seltog cmp${on ? ' on' : ''}${big ? ' big' : ''}`} aria-pressed={on}
    onClick={e => { e.preventDefault(); e.stopPropagation(); toggle(p); }}>
    <Icon n={on ? 'check' : 'cols'} s={15} />{on ? 'Comparando' : 'Comparar'}
  </button>;
}
