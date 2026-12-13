import seed from '../data/threads.json';
import { openForum, storageKey } from './forum.js';
import { diagram, mermaid } from './diagram.js';
import { parseGraph } from './composer.js';
import { directory, channelList, threadList, channelUrl, threadUrl, answers, byline, metadata } from './discussion.js';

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

for (const button of document.querySelectorAll('[data-open]')) {
  button.addEventListener('click', () => $('#' + button.dataset.open).showModal());
}
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.querySelector('[data-cancel]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    dialog.querySelector('output').textContent = '';
    dialog.querySelector('form').reset();
    if (location.hash === '#' + dialog.id) history.replaceState(null, '', location.pathname + location.search);
  });
}

function submit(selector, handler) {
  const form = $(selector);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const output = form.querySelector('output');
    output.textContent = '';
    try {
      handler(Object.fromEntries(new FormData(form)), output);
      if (form.id === 'thread-reply-form') $('#reply-body').value = '';
      else form.reset();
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
  $('#channel-links').innerHTML = channelList(channels);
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

  $('#ask-title').textContent = 'Ask in #' + channel.name;
  submit('#diagram-composer-form', fields => {
    const graph = fields.edges.trim() ? parseGraph(fields.edges) : undefined;
    const created = app.ask(id, fields, graph);
    location.assign(threadUrl(created.id));
  });
  if (location.hash === '#composer') $('#composer').showModal();
  $('#question').hidden = !thread;
  $('#no-questions').hidden = Boolean(thread);
  if (!thread) return;

  $('#question-title').textContent = thread.title;
  $('#question-body').textContent = thread.summary;
  $('#byline').innerHTML = byline(thread);
  $('#question-meta').innerHTML = metadata(thread);
  const render = initAnswers(thread);
  render(params.get('node'));
  submit('#thread-reply-form', ({ body, pin }, output) => {
    const reply = app.answer(thread.id, body, pin);
    const updated = app.view().threads.filter(t => t.channel === id);
    Object.assign(thread, updated.find(t => t.id === thread.id));
    $('#question-meta').innerHTML = metadata(thread);
    $('#ws-thread-list').innerHTML = threadList(updated, thread);
    render(reply.pinNodeId);
    output.textContent = 'Answer saved in this browser.';
  });
}

function initAnswers(thread) {
  const list = $('#thread-replies-list');
  const drawing = $('.drawing');
  const canvas = $('#diagram-svg');
  const pin = $('#reply-pin-node');
  const filter = $('#node-select');
  const nodes = thread.nodes || [];
  drawing.hidden = pin.hidden = filter.hidden = !nodes.length;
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

  function render(nodeId) {
    const active = nodes.find(n => n.id === nodeId)?.id || '';
    pin.value = filter.value = active;
    const replies = active ? thread.replies.filter(r => r.pinNodeId === active) : thread.replies;
    $('#thread-count-label').textContent = (active ? replies.length + '/' : '') + thread.replies.length;
    list.innerHTML = answers(replies);
    const link = threadUrl(thread.id) + (active ? '&node=' + encodeURIComponent(active) : '');
    $('#copy-link').dataset.copy = new URL(link, location.origin).href;
    if (!nodes.length) return;
    $('#copy-mermaid-btn').dataset.copy = mermaid(thread);
    if (active) drawing.open = true;
    draw();
  }

  function draw() {
    if (!drawing.open) return;
    const compact = canvas.parentElement.clientWidth < 500;
    const height = 194 * Math.ceil(nodes.length / 2) - 34;
    canvas.setAttribute('viewBox', compact ? '0 0 540 ' + height : '0 0 800 420');
    canvas.innerHTML = diagram(thread, compact);
    for (const el of canvas.querySelectorAll('[data-node-id]')) {
      el.setAttribute('aria-pressed', String(el.dataset.nodeId === filter.value));
    }
  }
  if (nodes.length) {
    setZoom(100);
    new ResizeObserver(draw).observe(canvas.parentElement);
    drawing.addEventListener('toggle', draw);
    filter.addEventListener('change', () => render(filter.value));
    canvas.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        event.target.closest('[data-node-id]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      }
    });
    $('#question').addEventListener('click', event => {
      const el = event.target.closest('button, [data-node-id]');
      if (!el) return;
      const { nodeId, jumpNode, zoom: step } = el.dataset;
      if (nodeId || jumpNode) {
        render(nodeId === filter.value ? '' : nodeId || jumpNode);
        const node = [...canvas.querySelectorAll('[data-node-id]')].find(n => n.dataset.nodeId === (nodeId || jumpNode));
        node?.focus();
      }
      if (step) setZoom(step === '0' ? 100 : zoom + Number(step) * 25);
    });
  }
  return render;
}

if ($('#directory')) initDirectory();
else initChannel();
