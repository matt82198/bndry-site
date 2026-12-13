import { escapeText as esc, icon } from './diagram.js';

export const channelUrl = id => '/channels?channel=' + encodeURIComponent(id);
export const threadUrl = id => '/channels?thread=' + encodeURIComponent(id);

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

export function channelList(channels) {
  return channels.map(channelLink).join('');
}

export function metadata(t) {
  return `<span class="status ${t.status === 'Open' ? 'open' : ''}">${esc(t.status)}</span><span>${esc(t.kind)}</span>`;
}

export function threadList(threads, current) {
  return threads.map(t => `
    <a href="${threadUrl(t.id)}" data-thread-id="${esc(t.id)}" ${t.id === current?.id ? 'aria-current="page"' : ''}>
      <strong>${esc(t.title)}</strong>
      <span class="subline">${metadata(t)}<span>${t.replies.length} ${t.replies.length === 1 ? 'answer' : 'answers'}</span></span>
    </a>`).join('');
}

export function byline(post) {
  return `<strong>${esc(post.author)}</strong> <span>${esc(post.time)}</span>`;
}

export function answers(replies) {
  if (!replies.length) return '<p class="empty">No answers here yet.</p>';
  return replies.map(r => `
    <article data-reply-id="${esc(r.id)}">
      <div class="subline">${byline(r)}
        ${r.pinNodeId ? `<button data-jump-node="${esc(r.pinNodeId)}">${esc(r.pinLabel)}</button>` : ''}
      </div>
      <p>${esc(r.body)}</p>
      ${r.code ? `<details><summary>View code</summary><pre><code>${esc(r.code)}</code></pre></details>` : ''}
    </article>`).join('');
}
