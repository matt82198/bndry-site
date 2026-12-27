import examples from '../data/threads.json' with { type: 'json' };
const exampleIds = new Set(examples.threads.map(t => t.id));
import { reactionEmoji } from './rules.js';
import { escapeText as esc, icon } from './diagram.js';

export const channelUrl = id => '/channels?channel=' + encodeURIComponent(id);
export const threadUrl = (id, node = '') => '/channels?thread=' + encodeURIComponent(id) +
  (node ? '&node=' + encodeURIComponent(node) : '');

// A fixed date reads the same in the built page and in the browser.
export const when = iso => (Number.isFinite(Date.parse(iso)) ? new Date(iso).toISOString().slice(0, 10) : '');

export function channelList(channels, threads, current) {
  const groups = [
    ['Channels', channels.filter(c => c.visibility === 'public')],
    ['Private', channels.filter(c => c.visibility === 'private')],
  ];
  const all = `<a class="ws-ch-btn" href="/channels" ${current ? '' : 'aria-current="location"'}>
    <span class="ws-ch-hash">#</span><span>All threads</span><span class="ws-ch-count">${threads.length}</span></a>`;
  return all + groups.filter(([, rooms]) => rooms.length).map(([title, rooms]) => `
    <div class="ws-group-label">${title}</div>
    ${rooms.map(c => `<a class="ws-ch-btn" href="${channelUrl(c.id)}" data-channel="${esc(c.id)}"
      ${c.id === current?.id ? 'aria-current="location"' : ''}>
      <span class="ws-ch-hash">${c.visibility === 'private' ? icon('lock', 14) : '#'}</span>
      <span class="ws-ch-name">${esc(c.name)}</span>
      <span class="ws-ch-count" data-channel-count="${esc(c.id)}">${threads.filter(t => t.channel === c.id).length}</span>
    </a>`).join('')}`).join('');
}

export function metadata(t) {
  const count = t.replies.length;
  return `<span class="tagchip">${esc(t.tag)}</span><span>${count} ${count === 1 ? 'reply' : 'replies'}</span>`;
}

export function threadList(threads) {
  return threads.map(t => `
    <a class="ws-thread-btn" href="${threadUrl(t.id)}" data-thread-id="${esc(t.id)}">
      <span class="subline"><span class="thread-channel">#${esc(t.channel)}</span>${metadata(t)}
        <span>${exampleIds.has(t.id) ? 'Example · ' : ''}${esc(t.author)}</span><time>${when(t.createdAt)}</time></span>
      <strong>${esc(t.title)}</strong>
      <span class="thread-preview">${esc(t.summary)}</span>
    </a>`).join('');
}

export function byline(post) {
  const initials = post.avatar || (post.author || '').replace(/^@/, '').slice(0, 2).toUpperCase();
  return `<span class="avatar-chip" aria-hidden="true">${esc(initials)}</span>
    <span class="reply-author-wrap"><strong class="reply-author">${esc(post.author)}</strong>
    <span class="reply-role">${esc(when(post.createdAt))}</span></span>`;
}

export function reactionButtons(reply) {
  const chips = Object.entries(reply.reactions ?? {}).filter(([, n]) => n > 0).map(([key, n]) =>
    `<button type="button" class="react-chip" data-react="${esc(key)}"
      aria-pressed="${Boolean(reply.reacted?.[key])}">${esc(reactionEmoji(key))} ${n}</button>`);
  return chips.join('') + '<button type="button" class="react-chip" data-add-reaction aria-haspopup="dialog">+ React</button>';
}

export function answers(replies, nodes) {
  if (!replies.length) return '<p class="empty">No replies here yet. Add the first one below.</p>';
  return replies.map(r => {
    const pin = nodes ? nodes.find(n => n.id === r.pinNodeId)
      : r.pinNodeId && { id: r.pinNodeId, label: r.pinLabel };
    return `<article class="reply-card" data-reply-id="${esc(r.id)}"${pin ? ` data-pin-node="${esc(pin.id)}"` : ''}>
      <div class="reply-head">${byline(r)}
        ${r.verdict ? `<span class="pill" data-tone="${esc(r.verdictTone)}">${esc(r.verdict)}</span>` : ''}
      </div>
      ${pin ? `<button type="button" class="pin-badge" data-jump-node="${esc(pin.id)}">↗ ${esc(pin.label)}</button>` : ''}
      <p class="reply-body">${esc(r.body)}</p>
      ${r.code ? `<pre class="reply-code"><code>${esc(r.code)}</code></pre>` : ''}
      <div class="reply-reactions">${reactionButtons(r)}</div>
    </article>`;
  }).join('');
}

export function nodeFilters(nodes) {
  return [{ id: '', label: 'All nodes' }, ...nodes].map(node => `
    <button type="button" class="btn sm" data-filter-node="${esc(node.id)}"
      aria-pressed="${!node.id}">${esc(node.label)}</button>`).join('');
}
