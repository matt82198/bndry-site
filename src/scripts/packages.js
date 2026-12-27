import { api, requireAccount } from './account.js';

let stars = new Map();
let revision = 0;

function paint() {
  for (const button of document.querySelectorAll('[data-star]')) {
    const current = stars.get(button.dataset.star);
    button.setAttribute('aria-pressed', String(Boolean(current?.mine)));
    button.setAttribute('aria-label', (current?.mine ? 'Unstar ' : 'Star ') + button.dataset.star + ', ' + (current?.count ?? 0) + ' stars');
    button.textContent = (current?.mine ? '★ ' : '☆ ') + (current?.count ?? 0);
  }
}

async function refresh(change) {
  const id = ++revision;
  const data = await api('/api/stars', change);
  if (id !== revision) return;
  stars = new Map(data.stars.map(row => [row.package, row]));
  paint();
}

const status = document.querySelector('[data-activity]');
function error(e) { if (status) status.textContent = e.message; }
if (status) {
  refresh().catch(error);
  window.addEventListener('bndry:identity', () => refresh().catch(error));
  window.addEventListener('bndry:cards', paint);
  document.addEventListener('click', event => {
    const button = event.target.closest('[data-star]');
    if (!button) return;
    const pkg = button.dataset.star;
    const starred = !stars.get(pkg)?.mine;
    requireAccount(button, async () => {
      button.disabled = true;
      try {
        await refresh({ package: pkg, starred });
        status.textContent = pkg + (starred ? ' starred.' : ' unstarred.');
      } catch (e) { error(e); }
      finally { button.disabled = false; }
    });
  });
}

const form = document.querySelector('[data-comment-form]');
if (form) {
  const pkg = form.dataset.commentForm;
  const list = document.querySelector('[data-comments]');
  const message = form.querySelector('textarea');
  const submit = form.querySelector('button');
  let latest = 0;
  async function show(body) {
    const current = ++latest;
    const { comments } = await api('/api/comments?package=' + encodeURIComponent(pkg), body);
    if (current !== latest) return;
    list.replaceChildren();
    if (!comments.length) list.textContent = 'No comments yet. Share a question or an example.';
    for (const comment of comments) {
      const post = document.createElement('article');
      const byline = document.createElement('strong');
      byline.textContent = comment.author + ' · ' + new Date(comment.createdAt).toLocaleDateString();
      const content = document.createElement('p');
      content.textContent = comment.body;
      post.append(byline, content);
      list.append(post);
    }
  }
  show().catch(e => { list.textContent = e.message; });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const body = message.value.trim();
    if (!body) return;
    requireAccount(submit, async () => {
      submit.disabled = true;
      try {
        await show({ package: pkg, body });
        if (message.value.trim() === body) message.value = '';
        status.textContent = 'Comment posted.';
      } catch (e) { error(e); }
      finally { submit.disabled = false; }
    });
  });
}
