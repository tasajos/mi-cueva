import sanitizeHtml from 'sanitize-html';

/**
 * Texto con formato de consultas y respuestas.
 * El navegador manda HTML del editor; aquí se deja solo lo permitido
 * (negrita, cursiva, subrayado, color, resaltado, alineación, sangría, citas, listas y enlaces).
 */
const COLOR = [/^#[0-9a-f]{3}$/i, /^#[0-9a-f]{6}$/i, /^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/];
const BLOCK = { 'text-align': [/^(left|center|right)$/], 'margin-left': [/^(24|48|72|96)px$/] };
const OPTS: sanitizeHtml.IOptions = {
  allowedTags: ['p', 'br', 'b', 'strong', 'i', 'em', 'u', 'ul', 'ol', 'li', 'a', 'span', 'blockquote'],
  allowedAttributes: { a: ['href', 'target', 'rel'], span: ['style'], p: ['style'], li: ['style'], blockquote: ['style'] },
  allowedStyles: {
    span: { color: COLOR, 'background-color': COLOR },
    p: BLOCK, li: { 'text-align': BLOCK['text-align'] }, blockquote: BLOCK,
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowedSchemesAppliedToAttributes: ['href'],
  allowProtocolRelative: false,
  disallowedTagsMode: 'discard',
  // div/span del editor se vuelven párrafos o desaparecen sin perder el texto
  transformTags: {
    div: 'p',
    strong: 'b',
    em: 'i',
    a: (tag, attribs) => ({ tagName: 'a', attribs: { href: attribs.href || '#', target: '_blank', rel: 'noopener noreferrer nofollow' } }),
  },
};

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const looksHtml = (s: string) => /<\/?(p|br|b|strong|i|em|u|ul|ol|li|a|div|span|blockquote)\b/i.test(s);

/** Convierte texto plano antiguo (sin etiquetas) a párrafos. */
function plainToHtml(s: string) {
  return s.split(/\n{2,}/).map(par => `<p>${escape(par).replace(/\n/g, '<br>')}</p>`).join('');
}

/** HTML seguro para guardar o mostrar. Acepta HTML del editor o texto plano. */
export function cleanRich(input: string | null | undefined): string {
  if (!input) return '';
  const html = looksHtml(input) ? input : plainToHtml(input);
  return sanitizeHtml(html, OPTS)
    .replace(/<span>([\s\S]*?)<\/span>/g, '$1') // span sin estilo permitido
    .replace(/ style=""/g, '')
    .replace(/<p>(\s|&nbsp;|<br\s*\/?>)*<\/p>/g, '') // párrafos vacíos
    .trim();
}

/** Texto sin etiquetas, para medir el largo real y validar. */
export function richToText(html: string): string {
  return sanitizeHtml(html.replace(/<(br|\/p|\/li|\/blockquote)\b[^>]*>/gi, ' '), { allowedTags: [], allowedAttributes: {} })
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ').trim();
}
