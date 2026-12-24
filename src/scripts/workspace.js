import seed from '../data/threads.json' with { type: 'json' };
import { api, currentAccount, initAccount, requireAccount, setSiteStatus, submitForm } from './account.js';
import { diagram, mermaid, previewSelection } from './diagram.js';
import { parseGraph, TEMPLATES } from './composer.js';
import {
  nodeFilters, channelList, threadList, channelUrl, threadUrl, answers, byline, metadata, reactionButtons,
} from './discussion.js';
import { VERDICTS } from './rules.js';
import { wireTip } from './tip.js';

const $ = selector => document.querySelector(selector);
const status = setSiteStatus;
const submit = submitForm;

const { openDialog } = initAccount();

// The tip stays hidden once dismissed. The inline script in the page hides it before paint.
try { wireTip($('#usage-tip'), $('#dismiss-tip'), localStorage); }
catch { wireTip($('#usage-tip'), $('#dismiss-tip'), { getItem() { return null; }, setItem() {} }); }

// Read-only copy of the public seed, used when the live forum cannot be reached.
function offline() {
  const channels = seed.channels.filter(c => c.visibility === 'public');
  const threads = seed.threads.filter(t => channels.some(c => c.id === t.channel)).map(t => ({
    ...t,
    replies: t.replies.map(r => ({
      ...r, reactions: {}, reacted: {},
      verdictTone: r.verdict ? VERDICTS[r.verdict] : undefined,
      pinLabel: t.nodes.find(n => n.id === r.pinNodeId)?.label,
    })),
  }));
  threads.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return { currentUser: null, channels, threads };
}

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

function initComposer() {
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
    const created = await api('/api/threads', fields);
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
  const thread = threads.find(t => t.id === params.get('thread'));
  const id = thread?.channel ?? params.get('channel');
  const channel = channels.find(c => c.id === id);
  if ((params.has('thread') && !thread) || (id !== null && !channel)) {
    location.replace('/channels');
    return;
  }
  const items = channel ? threads.filter(t => t.channel === id) : threads;
  if (channel) {
    $('#channel-name').textContent = '#' + channel.name;
    $('#channel-topic').textContent = channel.topic;
    $('#channel-topic').hidden = false;
    document.title = (thread ? thread.title + ' | ' : '') + '#' + channel.name + ' | bndry.dev';
  }
  $('#channel-links').innerHTML = channelList(channels, threads, channel);
  const rooms = $('#switch-channel');
  const options = () => channels.map(c =>
    new Option('#' + c.name + (c.visibility === 'private' ? ' (private)' : ''), c.id, c.id === id, c.id === id));
  rooms.replaceChildren(new Option('All threads', ''), ...options());
  rooms.value = id ?? '';
  rooms.addEventListener('change', () => location.assign(rooms.value ? channelUrl(rooms.value) : '/channels'));
  $('#choose-channel select').replaceChildren(new Option('Choose a channel', ''), ...options());
  $('#choose-channel').hidden = Boolean(channel);
  $('#thread-directory').hidden = Boolean(thread);
  $('#thread').hidden = !thread;
  if (!thread) {
    const search = $('#thread-search');
    const list = $('#ws-thread-list');
    const empty = $('#no-threads');
    function showThreads() {
      const query = search.value.trim().toLowerCase();
      const shown = items.filter(t => [t.title, t.summary, t.author, '#' + t.channel, t.tag,
        ...t.nodes.map(n => n.label), ...t.replies.map(r => r.body)]
        .some(field => field.toLowerCase().includes(query)));
      list.innerHTML = threadList(shown);
      list.scrollTop = 0;
      $('#thread-count').textContent = shown.length;
      empty.hidden = Boolean(shown.length);
      empty.textContent = query ? 'No matching threads. Try another search.' : 'No threads yet. Start one with New thread.';
    }
    // Keep the search and reading position on this history entry only.
    const saved = history.state?.directory;
    search.value = saved?.query ?? '';
    search.addEventListener('input', showThreads);
    list.addEventListener('click', event => {
      if (event.target.closest('a')) {
        history.replaceState({ directory: { query: search.value, top: list.scrollTop } }, '');
      }
    });
    showThreads();
    list.scrollTop = saved?.top ?? 0;
  }

  if (channel?.visibility === 'private') {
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

  if (channel) $('#thread-form-title').textContent = 'New thread in #' + channel.name;
  initComposer();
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
  }

  submit('#thread-reply-form', async ({ body, pin, verdict, code }, output) => {
    if (!currentAccount()) {
      requireAccount($('#thread-reply-form button[type="submit"]'), () => $('#thread-reply-form').requestSubmit());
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

  const picker = $('#emoji-picker');
  const query = $('#emoji-query');
  const grid = $('#emoji-grid');
  let target;
  let emojis;
  function showEmoji() {
    const term = query.value.trim().toLowerCase();
    const matches = emojis.filter(([glyph, data]) => glyph === term || data.name.toLowerCase().includes(term));
    if (!matches.length && term.length <= 32 && /\p{Extended_Pictographic}/u.test(term)) {
      const segments = [...new Intl.Segmenter().segment(term)];
      if (segments.length === 1) matches.push([term, { name: term }]);
    }
    grid.replaceChildren(...matches.map(([glyph, data]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = glyph;
      button.title = data.name;
      button.setAttribute('aria-label', data.name);
      return button;
    }));
    if (!matches.length) grid.textContent = 'No matching emoji.';
    grid.scrollTop = 0;
  }
  query.addEventListener('input', () => { if (emojis) showEmoji(); });
  grid.addEventListener('click', event => {
    const choice = event.target.closest('button');
    if (!choice) return;
    picker.close();
    vote(target, choice.textContent);
  });

  async function vote(button, key) {
    if (!currentAccount()) {
      requireAccount(button, () => vote(button, key));
      return;
    }
    const row = button.closest('.reply-reactions');
    if (!row || row.hasAttribute('aria-busy')) return;
    row.setAttribute('aria-busy', 'true');
    const output = $('#thread-reply-form output');
    try {
      const replyId = row.closest('[data-reply-id]').dataset.replyId;
      const result = await api('/api/reactions', { threadId: thread.id, replyId, key });
      const reply = thread.replies.find(r => r.id === replyId);
      Object.assign(reply, { reactions: result.reactions, reacted: result.reacted });
      row.innerHTML = reactionButtons(reply);
      row.querySelector('[data-add-reaction]').focus({ preventScroll: true });
      output.textContent = '';
    } catch (error) {
      output.textContent = error.message;
    } finally {
      row.removeAttribute('aria-busy');
    }
  }

  $('#thread-replies-list').addEventListener('click', async event => {
    const button = event.target.closest('[data-react], [data-add-reaction]');
    if (!button) return;
    if (button.dataset.react) return vote(button, button.dataset.react);
    target = button;
    query.value = '';
    openDialog(picker, button);
    if (!emojis) grid.textContent = 'Loading emoji…';
    try {
      emojis ??= Object.entries((await import('unicode-emoji-json/data-by-emoji.json')).default);
      showEmoji();
    } catch {
      grid.textContent = 'Could not load emoji. Close and try again.';
    }
  });
}

init();
