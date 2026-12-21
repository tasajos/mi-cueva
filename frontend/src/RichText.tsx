import { useEffect, useRef, useState, type ReactNode } from 'react';

/* Editor de texto con formato para consultas y respuestas.
   Genera HTML simple (negrita, cursiva, subrayado, listas, enlaces); el servidor lo limpia antes de guardar. */

const textLen = (el: HTMLElement) => (el.innerText || '').replace(/\u00a0/g, ' ').trim().length;
/** Largo del texto visible de un HTML (para validar antes de enviar). */
export function richLength(html: string) {
  if (!html) return 0;
  const d = document.createElement('div'); d.innerHTML = html;
  return (d.textContent || '').replace(/\u00a0/g, ' ').trim().length;
}
/** Texto simple a HTML de párrafo, para mensajes sugeridos. */
export const para = (t: string) => `<p>${t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`;

const safeUrl = (raw: string) => {
  const u = raw.trim();
  if (!u) return '';
  if (/^(https?:\/\/|mailto:|tel:)/i.test(u)) return u;
  if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return ''; // otros esquemas no se aceptan
  return `https://${u}`;
};

const Svg = ({ children }: { children: ReactNode }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const ICONS: Record<string, ReactNode> = {
  bold: <Svg><path d="M7 5h6a3.5 3.5 0 0 1 0 7H7z M7 12h7a3.5 3.5 0 0 1 0 7H7z" strokeWidth="2.4" /></Svg>,
  italic: <Svg><path d="M10 5h8 M6 19h8 M14 5l-4 14" /></Svg>,
  underline: <Svg><path d="M7 4v7a5 5 0 0 0 10 0V4 M5 20h14" /></Svg>,
  ul: <Svg><path d="M9 6h11 M9 12h11 M9 18h11 M4.5 6h.01 M4.5 12h.01 M4.5 18h.01" /></Svg>,
  ol: <Svg><path d="M10 6h10 M10 12h10 M10 18h10 M4 4.5h1.2V8 M3.8 14.2c0-1.6 2.6-1.6 2.6 0 0 1.2-2.6 1.8-2.6 3.3h2.7" strokeWidth="1.7" /></Svg>,
  link: <Svg><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2 M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2" /></Svg>,
  clear: <Svg><path d="M6 5h12 M12 5v6 M9 19h6 M12 15v4 M4 4l16 16" /></Svg>,
};

type Cmd = 'bold' | 'italic' | 'underline' | 'insertUnorderedList' | 'insertOrderedList';
const TOOLS: { cmd: Cmd; icon: string; label: string }[] = [
  { cmd: 'bold', icon: 'bold', label: 'Negrita (Ctrl+B)' },
  { cmd: 'italic', icon: 'italic', label: 'Cursiva (Ctrl+I)' },
  { cmd: 'underline', icon: 'underline', label: 'Subrayado (Ctrl+U)' },
  { cmd: 'insertUnorderedList', icon: 'ul', label: 'Lista con viñetas' },
  { cmd: 'insertOrderedList', icon: 'ol', label: 'Lista numerada' },
];

export function RichEditor({ value, onChange, placeholder, maxLength, label, minHeight = 96 }: {
  value: string; onChange: (html: string) => void; placeholder?: string; maxLength?: number; label: string; minHeight?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const range = useRef<Range | null>(null);
  const [on, setOn] = useState<Record<string, boolean>>({});
  const [len, setLen] = useState(0);
  const [linking, setLinking] = useState(false);
  const [url, setUrl] = useState('');

  // El contenido vive en el DOM; solo se reescribe si cambia desde afuera (p. ej. al limpiar o insertar una sugerencia)
  useEffect(() => {
    const el = ref.current; if (!el) return;
    if (el.innerHTML !== value) { el.innerHTML = value; }
    setLen(textLen(el));
  }, [value]);

  const emit = () => {
    const el = ref.current; if (!el) return;
    const n = textLen(el);
    setLen(n);
    // sin texto, se manda vacío para que el botón de enviar se apague y vuelva el texto de ayuda
    onChange(n === 0 && !el.querySelector('li') ? '' : el.innerHTML);
  };
  const refresh = () => {
    const el = ref.current; const s = document.getSelection();
    if (!el || !s || !s.anchorNode || !el.contains(s.anchorNode)) return;
    const st: Record<string, boolean> = {};
    for (const t of TOOLS) { try { st[t.cmd] = document.queryCommandState(t.cmd); } catch { /* sin soporte */ } }
    setOn(st);
  };
  useEffect(() => { document.addEventListener('selectionchange', refresh); return () => document.removeEventListener('selectionchange', refresh); }, []);

  const run = (cmd: string, arg?: string) => { ref.current?.focus(); document.execCommand(cmd, false, arg); emit(); refresh(); };
  const keep = () => { const s = document.getSelection(); if (s && s.rangeCount && ref.current?.contains(s.anchorNode)) range.current = s.getRangeAt(0).cloneRange(); };
  const restore = () => { const s = document.getSelection(); ref.current?.focus(); if (s && range.current) { s.removeAllRanges(); s.addRange(range.current); } };

  const addLink = () => {
    const href = safeUrl(url);
    setLinking(false); setUrl('');
    if (!href) return;
    restore();
    const s = document.getSelection();
    if (s && !s.isCollapsed) document.execCommand('createLink', false, href);
    else { const a = document.createElement('a'); a.href = href; a.textContent = href.replace(/^https?:\/\//, ''); document.execCommand('insertHTML', false, a.outerHTML + '&nbsp;'); }
    emit();
  };

  const over = !!maxLength && len > maxLength;
  return (
    <div className={`rte${over ? ' over' : ''}`}>
      <div className="rtebar" role="toolbar" aria-label="Formato del texto">
        {TOOLS.map((t, i) => <span key={t.cmd} style={{ display: 'contents' }}>
          {i === 3 && <i className="rtesep" aria-hidden="true" />}
          <button type="button" className={on[t.cmd] ? 'on' : ''} title={t.label} aria-label={t.label} aria-pressed={!!on[t.cmd]}
            onMouseDown={e => e.preventDefault()} onClick={() => run(t.cmd)}>{ICONS[t.icon]}</button>
        </span>)}
        <i className="rtesep" aria-hidden="true" />
        <button type="button" className={linking ? 'on' : ''} title="Agregar enlace" aria-label="Agregar enlace"
          onMouseDown={e => { e.preventDefault(); keep(); }} onClick={() => setLinking(v => !v)}>{ICONS.link}</button>
        <button type="button" title="Quitar formato" aria-label="Quitar formato"
          onMouseDown={e => e.preventDefault()} onClick={() => { run('removeFormat'); run('unlink'); }}>{ICONS.clear}</button>
        {maxLength ? <span className="rtecnt" aria-live="polite">{len} / {maxLength}</span> : null}
      </div>
      {linking && <div className="rtelink">
        <input className="in" type="url" inputMode="url" autoFocus placeholder="Pega aquí el enlace (por ejemplo, de Google Maps)" value={url}
          onChange={e => setUrl(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addLink(); } if (e.key === 'Escape') { setLinking(false); setUrl(''); } }} />
        <button type="button" className="btn sm" disabled={!safeUrl(url)} onClick={addLink}>Agregar</button>
        <button type="button" className="btn sm ghost" onClick={() => { setLinking(false); setUrl(''); }}>Cancelar</button>
      </div>}
      <div ref={ref} className="rtearea rich" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={label}
        data-placeholder={placeholder} style={{ minHeight }}
        onFocus={() => { try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* sin soporte */ } }}
        onInput={emit} onBlur={keep} onKeyUp={refresh} onMouseUp={refresh}
        onPaste={e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); }}
        onDrop={e => e.preventDefault()} />
    </div>
  );
}

/** Muestra un mensaje con formato. El HTML llega ya limpio desde el servidor. */
export function RichText({ html, className = '' }: { html: string; className?: string }) {
  return <div className={`rich ${className}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

export const initials = (name: string) => (name || '').trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() || '').join('') || '?';
export function Avatar({ name, kind }: { name: string; kind: 'student' | 'owner' }) {
  return <span className={`cvava ${kind}`} aria-hidden="true">{initials(name)}</span>;
}
