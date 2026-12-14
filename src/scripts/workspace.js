import seed from '../data/threads.json' with { type: 'json' };
import { openForum, storageKey } from './forum.js';
import { wireDialogs } from './dialogs.js';
import { diagram, mermaid, previewSelection } from './diagram.js';
import { parseGraph, TEMPLATES } from './composer.js';
import {
  nodeFilters, directory, channelList, threadList, channelUrl, threadUrl,
  answers, byline, metadata, reactionLabel,
} from './discussion.js';

const $ = selector => document.querySelector(selector);
const app = openForum(seed, {
  getItem: key => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
});
const { currentUser, channels, threads } = app.view();
const params = new URLSearchParams(location.search);
const user = $('#current-user');
user.value = currentUser;
user.addEventListener('change', () => {
  try {
    app.switchUser(user.value);
    location.replace('/');
  } catch (error) {
    user.value = currentUser;
    $('.local-info').textContent = error.message;
  }
});

// Recheck membership on back/forward navigation or changes from another tab.
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
window.addEventListener('storage', event => {
  if (!event.key || event.key === storageKey) location.reload();
});

const { openDialog } = wireDialogs(document, window);

function submit(selector, handler) {
  const form = $(selector);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const output = form.querySelector('output');
    output.textContent = '';
    try {
      handler(Object.fromEntries(new FormData(form)), output);
      if (form.id !== 'thread-reply-form') form.reset();
      form.closest('dialog')?.close();
    } catch (error) {
      output.textContent = error.message;
    }
  });
}

submit('#create form', fields => {
  const channel = app.createChannel(fields);
  location.assign(channelUrl(channel.id));
});

function initDirectory() {
  const search = $('#search');
  const scopes = document.querySelectorAll('[data-scope]');
  let privateOnly = false;
  function refresh() {
    $('#directory').innerHTML = directory(app.view(), search.value, privateOnly);
  }
  for (const button of scopes) {
    button.addEventListener('click', () => {
      for (const tab of scopes) tab.setAttribute('aria-pressed', String(tab === button));
      privateOnly = button.dataset.scope === 'private';
      refresh();
    });
  }
  search.addEventListener('input', refresh);
  refresh();
}

function initChannel() {
  const selected = threads.find(t => t.id === params.get('thread'));
  const id = params.has('thread') ? selected?.channel : params.get('channel') ?? seed.channels[0].id;
  const channel = channels.find(c => c.id === id);
  if (!channel) {
    location.replace('/');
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
  $('#question-count').textContent = items.length;
  const menu = $('#switch-thread');
  menu.replaceChildren(...items.map((t, i) => new Option((i + 1) + '. ' + t.title, t.id)));
  menu.hidden = !thread;
  if (thread) menu.value = thread.id;
  menu.addEventListener('change', () => location.assign(threadUrl(menu.value)));

  if (channel.visibility === 'private') {
    $('#membership').hidden = false;
    function renderMembers(members) {
      $('#members').replaceChildren(...members.map(name => {
        const item = document.createElement('li');
        item.textContent = name;
        return item;
      }));
    }
    renderMembers(channel.members);
    submit('#invite form', ({ identity }) => {
      const member = app.invite(id, identity);
      renderMembers(app.view().channels.find(c => c.id === id).members);
      $('.local-info').textContent = member + ' joined #' + channel.name + ' in this browser.';
    });
  }

  $('#reset-title').textContent = 'Reset local changes in #' + channel.name + '?';
  submit('#reset-local form', () => {
    app.resetLocal(id);
    const kept = app.view().threads.find(t => t.id === thread?.id && t.channel === id);
    location.replace(kept ? threadUrl(kept.id, $('#node-select').value) : channelUrl(id));
  });

  $('#ask-title').textContent = 'Ask in #' + channel.name;
  initComposer(id);
  if (location.hash === '#composer') openDialog($('#composer'), $('[data-open="composer"]'));
  $('#question').hidden = !thread;
  $('#no-questions').hidden = Boolean(thread);
  if (!thread) return;

  $('#question-title').textContent = thread.title;
  $('#question-body').textContent = thread.summary;
  $('#byline').innerHTML = byline(thread);
  $('#question-meta').innerHTML = metadata(thread);
  function refresh() {
    Object.assign(thread, app.view().threads.find(t => t.id === thread.id));
  }
  const render = initAnswers(thread);
  render(params.get('node'));
  submit('#thread-reply-form', ({ body, pin, verdict, code }, output) => {
    const reply = app.answer(thread.id, body, pin, { verdict, code });
    refresh();
    $('#question-meta').innerHTML = metadata(thread);
    $('#ws-thread-list').innerHTML = threadList(items, thread);
    render(reply.pinNodeId);
    $('#reply-body').value = $('#reply-verdict').value = $('#reply-example textarea').value = '';
    $('#reply-example').open = false;
    output.textContent = 'Answer saved in this browser.';
    const list = $('#thread-replies-list');
    list.scrollTop = list.scrollHeight;
  });

  $('#thread-replies-list').addEventListener('click', event => {
    const button = event.target.closest('[data-react]');
    if (!button) return;
    const replyId = button.closest('[data-reply-id]').dataset.replyId;
    const key = button.dataset.react;
    const output = $('#thread-reply-form output');
    try {
      const pressed = app.toggleReaction(thread.id, replyId, key);
      refresh();
      const reply = thread.replies.find(r => r.id === replyId);
      button.setAttribute('aria-pressed', String(pressed));
      button.textContent = reactionLabel(reply, key);
      output.textContent = '';
    } catch (error) {
      output.textContent = error.message;
    }
  });
}

function drawGraph(canvas, thread, prefix) {
  const compact = canvas.parentElement.clientWidth < 500;
  const height = 194 * Math.ceil(thread.nodes.length / 2) - 34;
  canvas.setAttribute('viewBox', compact ? '0 0 540 ' + height : '0 0 800 420');
  canvas.innerHTML = diagram(thread, compact, prefix);
}

function initComposer(id) {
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
      drawGraph($('#preview-svg'), { id: 'custom-preview', replies: [], ...graph }, 'preview');
    } catch (e) {
      error.textContent = e.message;
    }
  }
  for (const button of document.querySelectorAll('[data-template]')) {
    button.addEventListener('click', () => {
      const template = TEMPLATES[button.dataset.template];
      form.elements.title.value = template.title;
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
  submit('#diagram-composer-form', fields => {
    const graph = fields.edges.trim() ? parseGraph(fields.edges) : undefined;
    const created = app.ask(id, fields, graph);
    location.assign(threadUrl(created.id));
  });
}

function initAnswers(thread) {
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
  $('#answer-heading').textContent = hasGraph ? 'Critiques' : 'Answers';
  legend.innerHTML = nodeFilters(nodes);
  for (const node of nodes) {
    pin.add(new Option(node.label, node.id));
    filter.add(new Option(node.label, node.id));
  }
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
  }

  function focusNode(id) {
    const node = [...canvas.querySelectorAll('[data-node-id]')].find(n => n.dataset.nodeId === id);
    node?.focus();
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
    $('#question').addEventListener('click', event => {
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

if ($('#directory')) initDirectory();
else initChannel();
