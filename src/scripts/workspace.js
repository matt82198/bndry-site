import seed from '../data/threads.json' with { type: 'json' };
import { wireDialogs } from './dialogs.js';
import { diagram, mermaid, previewSelection } from './diagram.js';
import { parseGraph, TEMPLATES } from './composer.js';
import {
  nodeFilters, channelList, threadList, channelUrl, threadUrl, answers, byline, metadata, reactionLabel,
} from './discussion.js';
import { VERDICTS } from './rules.js';
import { wireTip } from './tip.js';

const identityKey = 'bndry.identity.v1';
const $ = selector => document.querySelector(selector);

function read(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key, value) {
  try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch { /* Storage may be off. */ }
}

// The tip stays hidden once dismissed. The inline script in the page hides it before paint.
wireTip($('#usage-tip'), $('#dismiss-tip'), localStorage);

let me = (() => {
  try {
    const saved = JSON.parse(read(identityKey));
    return saved?.id && saved?.username ? { id: saved.id, username: saved.username } : null;
  } catch { return null; }
})();

const status = message => { $('#status').textContent = message; };

function renderIdentity() {
  $('#identity-label').textContent = me ? me.username : 'Claim a username';
}

async function api(path, body, { anonymous = false } = {}) {
  const init = body === undefined
    ? { headers: { 'X-Bndry-User-Id': me?.id ?? '' } }
    : { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(anonymous ? body : { userId: me?.id, ...body }) };
  const response = await fetch(path, { mode: 'same-origin', credentials: 'omit', cache: 'no-store', ...init });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && me) {
      me = null;
      write(identityKey, null);
      renderIdentity();
      throw new Error('That username is not on the server any more. Claim it again.');
    }
    if (response.status === 429) throw new Error('Too many posts. Try again in a minute.');
    throw new Error(data.error || 'Something went wrong. Try again.');
  }
  return data;
}

// Read-only copy of the public seed, used when the live forum cannot be reached.
function offline() {
  const channels = seed.channels.filter(c => c.visibility === 'public');
  const threads = seed.threads.filter(t => channels.some(c => c.id === t.channel)).map(t => ({
    ...t,
    summary: t.summary,
    replies: t.replies.map(r => ({
      ...r, reactions: { fire: 0, target: 0, test: 0, ...r.reactions }, reacted: {},
      verdictTone: r.verdict ? VERDICTS[r.verdict] : undefined,
      pinLabel: t.nodes.find(n => n.id === r.pinNodeId)?.label,
    })),
  }));
  return { currentUser: null, channels, threads };
}

let pending = null;
const { openDialog } = (() => {
  // Gate the actions that need a username before the generic dialog wiring runs.
  for (const button of document.querySelectorAll('[data-open="composer"], [data-open="create"], [data-open="invite"]')) {
    button.addEventListener('click', event => {
      if (me) return;
      event.stopImmediatePropagation();
      pending = () => button.click();
      $('[data-signout]').hidden = true;
      openIdentity(button);
    }, true);
  }
  return wireDialogs(document, window);
})();

function openIdentity(opener) {
  $('[data-signout]').hidden = !me;
  openDialog($('#identity'), opener);
}

$('#identity-trigger').addEventListener('click', () => { $('[data-signout]').hidden = !me; });

function submit(selector, handler) {
  const form = $(selector);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const output = form.querySelector('output');
    output.textContent = '';
    try {
      await handler(Object.fromEntries(new FormData(form)), output);
      if (form.id !== 'thread-reply-form') form.reset();
      form.closest('dialog')?.close();
    } catch (error) {
      output.textContent = error.message;
    }
  });
}

submit('#identity form', async fields => {
  const saved = await api('/api/users', fields, { anonymous: true });
  me = { id: saved.id, username: saved.username };
  write(identityKey, JSON.stringify(me));
  renderIdentity();
  status('Signed in as ' + me.username + '.');
  const next = pending;
  pending = null;
  if (next) setTimeout(next, 0);
});

$('[data-signout]').addEventListener('click', () => {
  me = null;
  pending = null;
  write(identityKey, null);
  renderIdentity();
  $('#identity').close();
  location.reload();
});
renderIdentity();

window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });

const params = new URLSearchParams(location.search);

async function load() {
  try {
    return await api('/api/forum');
  } catch {
    status('The live forum is unreachable. Showing a read-only copy; posting is off.');
    return offline();
  }
}

function drawGraph(canvas, thread, prefix) {
  const compact = canvas.parentElement.clientWidth < 500;
  const height = 194 * Math.ceil(thread.nodes.length / 2) - 34;
  canvas.setAttribute('viewBox', compact ? '0 0 540 ' + height : '0 0 800 420');
  canvas.innerHTML = diagram(thread, compact, prefix);
}

function initComposer(channelId) {
  const form = $('#diagram-composer-form');
  const edges = $('#composer-edges');
  const preview = $('#composer-preview');
  const attachment = $('#attachment');
  const error = $('#preview-error');
  function update() {
    preview.hidden = true;
    error.textContent = '';
    if (!edges.value.trim()) return;
    try {
      const graph = parseGraph(edges.value);
      preview.hidden = false;
      drawGraph($('#preview-svg'), { id: 'thread-preview', replies: [], ...graph }, 'preview');
    } catch (e) {
      error.textContent = e.message;
    }
  }
  for (const button of document.querySelectorAll('[data-template]')) {
    button.addEventListener('click', () => {
      const template = TEMPLATES[button.dataset.template];
      form.elements.title.value = template.title;
      form.elements.tag.value = template.tag;
      form.elements.body.value = template.summary;
      edges.value = template.edges;
      attachment.open = true;
      update();
      edges.focus();
    });
  }
  edges.addEventListener('input', update);
  attachment.addEventListener('toggle', update);
  $('#composer').addEventListener('close', () => {
    attachment.open = false;
    preview.hidden = true;
    error.textContent = '';
  });
  submit('#diagram-composer-form', async fields => {
    const created = await api('/api/threads', { channelId, ...fields });
    location.assign(threadUrl(created.id));
  });
}

function initAnswers(thread, onNodeChange) {
  const list = $('#thread-replies-list');
  const drawing = $('.drawing');
  const canvas = $('#diagram-svg');
  const pin = $('#reply-pin-node');
  const filter = $('#node-select');
  const nodes = thread.nodes || [];
  const legend = $('#node-filter-bar');
  const hasGraph = Boolean(nodes.length);
  drawing.hidden = pin.hidden = filter.hidden = !hasGraph;
  $('#reply-verdict').hidden = $('#reply-example').hidden = !hasGraph;
  $('#answer-heading').textContent = hasGraph ? 'Critiques' : 'Replies';
  legend.innerHTML = nodeFilters(nodes);
  pin.replaceChildren(new Option('General reply', ''), ...nodes.map(n => new Option(n.label, n.id)));
  filter.replaceChildren(new Option('All nodes', ''), ...nodes.map(n => new Option(n.label, n.id)));
  let zoom = 100;
  function setZoom(value) {
    zoom = Math.min(200, Math.max(75, value));
    canvas.style.width = zoom + '%';
    $('[data-zoom="0"]').textContent = zoom + '%';
    $('[data-zoom="-1"]').disabled = zoom === 75;
    $('[data-zoom="1"]').disabled = zoom === 200;
    if (zoom === 100) $('.viewport').scrollTo(0, 0);
  }

  function markSelection() {
    for (const el of canvas.querySelectorAll('[data-node-id]')) {
      el.setAttribute('aria-pressed', String(el.dataset.nodeId === filter.value));
    }
    for (const el of legend.querySelectorAll('[data-filter-node]')) {
      el.setAttribute('aria-pressed', String(el.dataset.filterNode === filter.value));
    }
  }

  function select(nodeId) {
    const active = nodes.find(n => n.id === nodeId)?.id || '';
    pin.value = filter.value = active;
    const { replies, href } = hasGraph ? previewSelection(thread, active)
      : { replies: thread.replies, href: threadUrl(thread.id) };
    $('#thread-count-label').textContent = (active ? replies.length + '/' : '') + thread.replies.length;
    list.innerHTML = answers(replies, nodes);
    list.scrollTop = 0;
    $('#copy-link').dataset.copy = new URL(href, location.origin).href;
    if (location.pathname + location.search !== href) history.replaceState(null, '', href + location.hash);
    if (hasGraph) markSelection();
    onNodeChange?.(active);
  }

  function focusNode(id) {
    [...canvas.querySelectorAll('[data-node-id]')].find(n => n.dataset.nodeId === id)?.focus();
  }

  function draw() {
    const focused = document.activeElement?.dataset.nodeId;
    drawGraph(canvas, thread, 'room');
    markSelection();
    if (focused) focusNode(focused);
  }

  function toggle(id) {
    select(id === filter.value ? '' : id);
    focusNode(id);
  }

  if (hasGraph) {
    $('#copy-mermaid-btn').dataset.copy = mermaid(thread);
    setZoom(100);
    new ResizeObserver(draw).observe(canvas.parentElement);
    filter.addEventListener('change', () => select(filter.value));
    pin.addEventListener('change', () => select(pin.value));
    canvas.addEventListener('keydown', event => {
      const node = event.target.closest('[data-node-id]');
      if (node && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        toggle(node.dataset.nodeId);
      }
    });
    $('#thread').addEventListener('click', event => {
      const el = event.target.closest('button, [data-node-id]');
      if (!el) return;
      const { nodeId, jumpNode, filterNode, zoom: step } = el.dataset;
      if (nodeId) toggle(nodeId);
      if (jumpNode) {
        select(jumpNode);
        focusNode(jumpNode);
      }
      if (filterNode !== undefined) select(filterNode);
      if (step) setZoom(step === '0' ? 100 : zoom + Number(step) * 25);
    });
  }
  return nodeId => {
    if (hasGraph) draw();
    select(nodeId);
  };
}

async function init() {
  const state = await load();
  const { channels, threads } = state;
  const selected = threads.find(t => t.id === params.get('thread'));
  const id = params.has('thread') ? selected?.channel : params.get('channel') ?? channels[0]?.id;
  const channel = channels.find(c => c.id === id);
  if (!channel) {
    if (location.pathname + location.search !== '/') location.replace('/');
    return;
  }
  const items = threads.filter(t => t.channel === id);
  const thread = selected || items[0];
  $('#channel-name').textContent = '#' + channel.name;
  $('#channel-topic').textContent = channel.topic;
  document.title = (thread ? thread.title + ' | ' : '') + '#' + channel.name + ' | bndry.dev';
  $('#channel-links').innerHTML = channelList(channels, threads, channel);
  const rooms = $('#switch-channel');
  rooms.replaceChildren(...channels.map(c =>
    new Option('#' + c.name + (c.visibility === 'private' ? ' (private)' : ''), c.id)));
  rooms.value = id;
  rooms.addEventListener('change', () => location.assign(channelUrl(rooms.value)));
  $('#ws-thread-list').innerHTML = threadList(items, thread);
  $('#thread-count').textContent = items.length;
  const menu = $('#switch-thread');
  menu.replaceChildren(...items.map((t, i) => new Option((i + 1) + '. ' + t.title, t.id)));
  menu.hidden = !thread;
  if (thread) menu.value = thread.id;
  menu.addEventListener('change', () => location.assign(threadUrl(menu.value)));

  if (channel.visibility === 'private') {
    $('#membership').hidden = false;
    const renderMembers = members => {
      $('#members').replaceChildren(...members.map(name => {
        const item = document.createElement('li');
        item.textContent = name;
        return item;
      }));
    };
    renderMembers(channel.members);
    submit('#invite form', async ({ invitee }) => {
      const result = await api('/api/channels/invite', { channelId: id, invitee });
      renderMembers(result.members);
      status(result.member + ' joined #' + channel.name + '.');
    });
  }

  submit('#create form', async fields => {
    const created = await api('/api/channels', fields);
    location.assign(channelUrl(created.id));
  });

  $('#thread-form-title').textContent = 'New thread in #' + channel.name;
  initComposer(id);
  $('#thread').hidden = !thread;
  $('#no-threads').hidden = Boolean(thread);
  if (!thread) return;

  $('#thread-title').textContent = thread.title;
  $('#thread-body').textContent = thread.summary;
  $('#byline').innerHTML = byline(thread);
  $('#thread-meta').innerHTML = metadata(thread);
  const render = initAnswers(thread);
  render(params.get('node'));

  async function refresh() {
    const refreshed = await api('/api/forum');
    Object.assign(thread, refreshed.threads.find(t => t.id === thread.id));
    $('#thread-meta').innerHTML = metadata(thread);
    $('#ws-thread-list').innerHTML = threadList(refreshed.threads.filter(t => t.channel === id), thread);
  }

  submit('#thread-reply-form', async ({ body, pin, verdict, code }, output) => {
    if (!me) {
      pending = () => $('#thread-reply-form').requestSubmit();
      openIdentity($('#thread-reply-form button[type="submit"]'));
      throw new Error('Claim a username to reply. Your text is kept.');
    }
    const reply = await api('/api/replies', { threadId: thread.id, body, pinNodeId: pin, verdict, code });
    await refresh();
    render(reply.pinNodeId);
    $('#reply-body').value = $('#reply-verdict').value = $('#reply-example textarea').value = '';
    $('#reply-example').open = false;
    output.textContent = 'Reply posted.';
    const list = $('#thread-replies-list');
    list.scrollTop = list.scrollHeight;
  });

  $('#thread-replies-list').addEventListener('click', async event => {
    const button = event.target.closest('[data-react]');
    if (!button) return;
    const output = $('#thread-reply-form output');
    if (!me) {
      pending = () => button.click();
      openIdentity(button);
      return;
    }
    try {
      const replyId = button.closest('[data-reply-id]').dataset.replyId;
      const result = await api('/api/reactions', { threadId: thread.id, replyId, key: button.dataset.react });
      const reply = thread.replies.find(r => r.id === replyId);
      Object.assign(reply, { reactions: result.reactions, reacted: result.reacted });
      button.setAttribute('aria-pressed', String(result.pressed));
      button.textContent = reactionLabel(reply, button.dataset.react);
      output.textContent = '';
    } catch (error) {
      output.textContent = error.message;
    }
  });
}

init();
