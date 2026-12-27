import { marked } from 'marked';
import sanitize from 'sanitize-html';

export function readme(source, base) {
  return sanitize(marked.parse(source), {
    allowedTags: ['p','strong','em','del','code','pre','ul','ol','li','h1','h2','h3','h4','h5','h6',
      'br','a','blockquote','table','th','td','tr','thead','tbody','hr','details','summary'],
    allowedAttributes: { a: ['href', 'rel'], ol: ['start'] },
    allowedSchemes: ['https'], allowProtocolRelative: false,
    transformTags: {
      a(tagName, attrs) {
        try {
          const target = new URL(attrs.href, base);
          if (target.protocol === 'https:') return { tagName, attribs: { href: target.href, rel: 'noreferrer' } };
        } catch {}
        return { tagName: 'span', attribs: {} };
      },
    },
  });
}

// Custom artwork is local, reviewed source, never fetched from an unmerged PR.
// No script, links, forms, remote requests, shared origin or parent stylesheet.
export function artwork(html, css) {
  const fragment = sanitize(html, {
    allowedTags: ['p','strong','em','code','pre','div','span','small','h2','h3','ol','ul','li','br','section'],
    allowedAttributes: { '*': ['class'] },
  });
  const csp = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
  return `<!doctype html><html lang="en"><head><meta http-equiv="Content-Security-Policy" content="${csp}"><style>${css.replaceAll('<', '')}</style></head><body>${fragment}</body></html>`;
}
