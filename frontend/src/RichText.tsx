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
  undo: <Svg><path d="M9 14 4 9l5-5 M4 9h10a6 6 0 0 1 0 12h-3" /></Svg>,
  redo: <Svg><path d="M15 14l5-5-5-5 M20 9H10a6 6 0 0 0 0 12h3" /></Svg>,
  left: <Svg><path d="M4 6h16 M4 10h10 M4 14h16 M4 18h10" /></Svg>,
  center: <Svg><path d="M4 6h16 M7 10h10 M4 14h16 M7 18h10" /></Svg>,
  right: <Svg><path d="M4 6h16 M10 10h10 M4 14h16 M10 18h10" /></Svg>,
  outdent: <Svg><path d="M11 6h9 M11 12h9 M11 18h9 M7 9l-3 3 3 3" /></Svg>,
  indent: <Svg><path d="M11 6h9 M11 12h9 M11 18h9 M4 9l3 3-3 3" /></Svg>,
  quote: <Svg><path d="M5 17c2-1 3-3 3-5H5V7h5v5c0 3-1.5 5-4 6z M14 17c2-1 3-3 3-5h-3V7h5v5c0 3-1.5 5-4 6z" strokeWidth="1.7" /></Svg>,
  color: <Svg><path d="M6 16 12 4l6 12 M8.5 12h7" /></Svg>,
  mark: <Svg><path d="M14 4l6 6-9 9H5v-6z M12 6l6 6" strokeWidth="1.8" /></Svg>,
  clear: <Svg><path d="M6 5h12 M12 5v6 M9 19h6 M12 15v4 M4 4l16 16" /></Svg>,
};

type Tool = { cmd: string; icon: string; label: string; state?: boolean };
// Cada grupo va separado por una línea en la barra
const GROUPS: Tool[][] = [
  [{ cmd: 'undo', icon: 'undo', label: 'Deshacer (Ctrl+Z)' }, { cmd: 'redo', icon: 'redo', label: 'Rehacer (Ctrl+Y)' }],
  [{ cmd: 'bold', icon: 'bold', label: 'Negrita (Ctrl+B)', state: true }, { cmd: 'italic', icon: 'italic', label: 'Cursiva (Ctrl+I)', state: true },
    { cmd: 'underline', icon: 'underline', label: 'Subrayado (Ctrl+U)', state: true }, { cmd: 'color', icon: 'color', label: 'Color del texto' }, { cmd: 'mark', icon: 'mark', label: 'Resaltar' }],
  [{ cmd: 'justifyLeft', icon: 'left', label: 'Alinear a la izquierda', state: true }, { cmd: 'justifyCenter', icon: 'center', label: 'Centrar', state: true }, { cmd: 'justifyRight', icon: 'right', label: 'Alinear a la derecha', state: true }],
  [{ cmd: 'insertUnorderedList', icon: 'ul', label: 'Lista con viñetas', state: true }, { cmd: 'insertOrderedList', icon: 'ol', label: 'Lista numerada', state: true },
    { cmd: 'outdent', icon: 'outdent', label: 'Reducir sangría' }, { cmd: 'indent', icon: 'indent', label: 'Aumentar sangría' }, { cmd: 'quote', icon: 'quote', label: 'Cita', state: true }],
  [{ cmd: 'link', icon: 'link', label: 'Agregar enlace' }, { cmd: 'clear', icon: 'clear', label: 'Quitar formato' }],
];
const STATEFUL = GROUPS.flat().filter(t => t.state && t.cmd !== 'quote').map(t => t.cmd);
// Colores que se leen bien sobre las burbujas claras. El servidor solo acepta colores en formato #hex o rgb().
const COLORS = [['#111827', 'Negro'], ['#B42318', 'Rojo'], ['#C2410C', 'Naranja'], ['#166534', 'Verde'], ['#1D4ED8', 'Azul'], ['#7C3AED', 'Morado'], ['#6B7280', 'Gris']];
const MARKS = [['#FEF08A', 'Amarillo'], ['#BBF7D0', 'Verde'], ['#BFDBFE', 'Celeste'], ['#FBCFE8', 'Rosa'], ['#FED7AA', 'Naranja']];
const STEP = 24, MAX_INDENT = 96;

export function RichEditor({ value, onChange, placeholder, maxLength, label, minHeight = 96 }: {
  value: string; onChange: (html: string) => void; placeholder?: string; maxLength?: number; label: string; minHeight?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const range = useRef<Range | null>(null);
  const [on, setOn] = useState<Record<string, boolean>>({});
  const [len, setLen] = useState(0);
  const [linking, setLinking] = useState(false);
  const [pal, setPal] = useState<'color' | 'mark' | null>(null);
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
  /** Párrafo, cita o punto de lista donde está el cursor. */
  const block = (): HTMLElement | null => {
    const el = ref.current; let n: Node | null | undefined = document.getSelection()?.anchorNode;
    while (el && n && n !== el) { if (n.nodeType === 1 && /^(P|BLOCKQUOTE|LI|DIV)$/.test(n.nodeName)) return n as HTMLElement; n = n.parentNode; }
    return null;
  };
  const refresh = () => {
    const el = ref.current; const s = document.getSelection();
    if (!el || !s || !s.anchorNode || !el.contains(s.anchorNode)) return;
    const st: Record<string, boolean> = {};
    for (const c of STATEFUL) { try { st[c] = document.queryCommandState(c); } catch { /* sin soporte */ } }
    st.quote = !!block()?.closest('blockquote');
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

  const indent = (dir: 1 | -1) => {
    ref.current?.focus();
    let b = block();
    if (!b) { document.execCommand('formatBlock', false, 'p'); b = block(); }
    if (!b) return;
    if (b.nodeName === 'LI') return run(dir > 0 ? 'indent' : 'outdent'); // en listas, sublista
    const next = Math.max(0, Math.min(MAX_INDENT, (parseInt(b.style.marginLeft) || 0) + dir * STEP));
    b.style.marginLeft = next ? `${next}px` : '';
    if (!b.getAttribute('style')) b.removeAttribute('style');
    emit();
  };
  const paint = (kind: 'color' | 'mark', value: string) => {
    ref.current?.focus();
    document.execCommand('styleWithCSS', false, 'true');
    document.execCommand(kind === 'color' ? 'foreColor' : 'hiliteColor', false, value);
    document.execCommand('styleWithCSS', false, 'false');
    setPal(null); emit();
  };
  const act = (cmd: string) => {
    if (cmd === 'link') { setPal(null); return setLinking(v => !v); }
    if (cmd === 'color' || cmd === 'mark') { setLinking(false); return setPal(p => (p === cmd ? null : cmd)); }
    if (cmd === 'clear') { run('removeFormat'); return run('unlink'); }
    if (cmd === 'indent') return indent(1);
    if (cmd === 'outdent') return indent(-1);
    if (cmd === 'quote') return run('formatBlock', block()?.closest('blockquote') ? 'p' : 'blockquote');
    run(cmd);
  };
  const isOn = (cmd: string) => cmd === 'link' ? linking : cmd === 'color' || cmd === 'mark' ? pal === cmd : !!on[cmd];

  const over = !!maxLength && len > maxLength;
  return (
    <div className={`rte${over ? ' over' : ''}`}>
      <div className="rtebar" role="toolbar" aria-label="Formato del texto">
        {GROUPS.map((g, i) => <span key={i} style={{ display: 'contents' }}>
          {i > 0 && <i className="rtesep" aria-hidden="true" />}
          {g.map(t => <button key={t.cmd} type="button" className={isOn(t.cmd) ? 'on' : ''} title={t.label} aria-label={t.label} aria-pressed={isOn(t.cmd)}
            onMouseDown={e => { e.preventDefault(); if (t.cmd === 'link') keep(); }} onClick={() => act(t.cmd)}>{ICONS[t.icon]}</button>)}
        </span>)}
        {maxLength ? <span className="rtecnt" aria-live="polite">{len} / {maxLength}</span> : null}
      </div>
      {pal && <div className="rtepal" role="group" aria-label={pal === 'color' ? 'Color del texto' : 'Color de resaltado'}>
        <span>{pal === 'color' ? 'Color del texto' : 'Resaltar con'}</span>
        {(pal === 'color' ? COLORS : MARKS).map(([c, name]) => <button key={c} type="button" title={name} aria-label={name} style={{ background: c }}
          onMouseDown={e => e.preventDefault()} onClick={() => paint(pal, c)} />)}
        {pal === 'mark' && <button type="button" className="none" onMouseDown={e => e.preventDefault()} onClick={() => paint('mark', 'transparent')}>Sin resaltado</button>}
      </div>}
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
