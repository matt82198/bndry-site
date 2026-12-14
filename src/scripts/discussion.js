import { escapeText as esc, icon } from './diagram.js';

export const channelUrl = id => '/channels?channel=' + encodeURIComponent(id);
export const threadUrl = (id, node = '') => '/channels?thread=' + encodeURIComponent(id) +
  (node ? '&node=' + encodeURIComponent(node) : '');

function channelLink(c) {
  const label = c.visibility === 'private' ? '<span class="private">' + icon('lock', 13) + 'Private</span>' : '';
  return `<a data-channel="${esc(c.id)}" href="${channelUrl(c.id)}"><span class="hash">#</span>${esc(c.name)}${label}</a>`;
}

export function directory({ channels, threads }, query = '', privateOnly = false) {
  const term = query.trim().toLowerCase();
  const matches = s => s.toLowerCase().includes(term);
  const groups = [[], []];
  for (const c of channels) {
    if (privateOnly && c.visibility !== 'private') continue;
    const questions = threads.filter(t => t.channel === c.id);
    const latest = matches(c.name + ' ' + c.topic) ? questions[0] :
      questions.find(t => matches(t.title + ' ' + t.kind + ' ' + t.summary));
    if (!latest && !matches(c.name + ' ' + c.topic)) continue;
    const open = questions.filter(t => t.status === 'Open').length;
    groups[c.project ? 1 : 0].push(`
      <div class="directory-row">
        <div class="topic">${channelLink(c)}<p>${esc(c.topic)}</p></div>
        <div class="recent">${latest ? `
          <a data-home-thread="${esc(latest.id)}" href="${threadUrl(latest.id)}">${esc(latest.title)}</a>
          <div class="subline">${metadata(latest)}<span>${esc(latest.author)}</span></div>` :
          `<a href="${channelUrl(c.id)}#composer">Ask the first question</a>`}
        </div>
        <div class="total">${open}<span> open</span></div>
      </div>`);
  }
  const [main, projects] = groups;
  if (!main.length && !projects.length) return '<p class="empty">No matching channels. Try a different search or create a channel.</p>';
  return `<div class="directory-row headings" aria-hidden="true">
      <span>Channel</span><span>${term ? 'Question' : 'Latest question'}</span><span>Open</span>
    </div>${main.join('')}${projects.length ? `<details class="projects" ${term ? 'open' : ''}>
      <summary>Project channels (${projects.length})</summary>${projects.join('')}</details>` : ''}`;
}

export function channelList(channels, threads, current) {
  const groups = [
    ['Channels', channels.filter(c => !c.project && c.visibility === 'public')],
    ['Project channels', channels.filter(c => c.project && c.visibility === 'public')],
    ['Private', channels.filter(c => c.visibility === 'private')],
  ];
  return groups.filter(([, rooms]) => rooms.length).map(([title, rooms]) => `
    <div class="ws-group-label">${title}</div>
    ${rooms.map(c => `<a class="ws-ch-btn" href="${channelUrl(c.id)}" data-channel="${esc(c.id)}"
      ${c.id === current.id ? 'aria-current="location"' : ''}>
      <span class="ws-ch-hash">${c.visibility === 'private' ? icon('lock', 14) : '#'}</span>
      <span class="ws-ch-name">${esc(c.name)}</span>
      <span class="ws-ch-count" data-channel-count="${esc(c.id)}">${threads.filter(t => t.channel === c.id).length}</span>
    </a>`).join('')}`).join('');
}

export function metadata(t) {
  return `<span class="status ${t.status === 'Open' ? 'open' : ''}">${esc(t.status)}</span><span>${esc(t.kind)}</span>`;
}

export function threadList(threads, current) {
  return threads.map(t => `
    <a class="ws-thread-btn" href="${threadUrl(t.id)}" data-thread-id="${esc(t.id)}" ${t.id === current?.id ? 'aria-current="page"' : ''}>
      <strong>${esc(t.title)}</strong>
      <span class="subline">${metadata(t)}<span>${t.replies.length} ${t.replies.length === 1 ? 'answer' : 'answers'}</span></span>
    </a>`).join('');
}

export function byline(post) {
  const initials = post.avatar || (post.author || '').replace(/^@/, '').slice(0, 2).toUpperCase();
  return `<span class="avatar-chip" aria-hidden="true">${esc(initials)}</span>
    <span class="reply-author-wrap"><strong class="reply-author">${esc(post.author)}</strong>
    <span class="reply-role">${[post.role, post.time].filter(Boolean).map(esc).join(' · ')}</span></span>`;
}

const reactions = { fire: '🔥', target: '🎯', test: '🧪' };

export function reactionLabel(reply, key) {
  return reactions[key] + ' ' + (reply.reactions?.[key] ?? 0);
}

export function answers(replies, nodes) {
  if (!replies.length) return '<p class="empty">No answers here yet. Add the first one below.</p>';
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
      <div class="reply-reactions">
        ${Object.keys(reactions).map(key => `<button type="button" class="react-chip"
          data-react="${key}" aria-pressed="${Boolean(r.reacted?.[key])}">${esc(reactionLabel(r, key))}</button>`).join('')}
      </div>
    </article>`;
  }).join('');
}

export function nodeFilters(nodes) {
  return [{ id: '', label: 'All nodes' }, ...nodes].map(node => `
    <button type="button" class="btn sm" data-filter-node="${esc(node.id)}"
      aria-pressed="${!node.id}">${esc(node.label)}</button>`).join('');
}
