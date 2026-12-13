import seed from '../data/threads.json';
import { openForum, storageKey } from './forum.js';
import { wireDialogs } from './dialogs.js';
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

const { openDialog } = wireDialogs(document, window);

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
    const created = app.ask(id, fields);
    location.assign(threadUrl(created.id));
  });
  if (location.hash === '#composer') openDialog($('#composer'), $('[data-open="composer"]'));
  $('#question').hidden = !thread;
  $('#no-questions').hidden = Boolean(thread);
  if (!thread) return;

  $('#question-title').textContent = thread.title;
  $('#question-body').textContent = thread.summary;
  $('#byline').innerHTML = byline(thread);
  $('#question-meta').innerHTML = metadata(thread);
  const render = initAnswers(thread);
  render();
  submit('#thread-reply-form', ({ body }, output) => {
    app.answer(thread.id, body);
    const updated = app.view().threads.filter(t => t.channel === id);
    Object.assign(thread, updated.find(t => t.id === thread.id));
    $('#question-meta').innerHTML = metadata(thread);
    $('#ws-thread-list').innerHTML = threadList(updated, thread);
    render();
    output.textContent = 'Answer saved in this browser.';
  });
}

function initAnswers(thread) {
  const list = $('#thread-replies-list');
  function render() {
    $('#thread-count-label').textContent = String(thread.replies.length);
    list.innerHTML = answers(thread.replies);
    $('#copy-link').dataset.copy = new URL(threadUrl(thread.id), location.origin).href;
  }
  return render;
}

if ($('#directory')) initDirectory();
else initChannel();
