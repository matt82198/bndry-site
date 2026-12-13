export const kinds = ['Unsolved', 'Theory', 'R&D', 'Starter'];
export const storageKey = 'bndry.forum.v1';

function required(value, label, max) {
  const text = value?.trim();
  if (!text || text.length > max) throw new Error('Enter ' + label + ' (up to ' + max + ' characters).');
  return text;
}

function identity(value) {
  const name = required(value, 'a handle or email', 128).toLowerCase();
  if (/^@?[a-z0-9][a-z0-9_.-]{0,31}$/.test(name)) return '@' + name.replace(/^@/, '');
  if (/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(name)) return name;
  throw new Error('Use a handle like @leo or an email like name@example.org.');
}

// Store only additions and preferences. The static examples can change between builds.
export function openForum(seed, storage) {
  function read() {
    try {
      const data = JSON.parse(storage.getItem(storageKey));
      if (seed.users.includes(data?.currentUser) &&
          ['channels', 'invites', 'threads', 'answers'].every(k => Array.isArray(data[k]))) return data;
    } catch { /* Storage may be disabled or contain an incomplete write. */ }
    // The previous site stored diagrams and replies separately. Leave those keys untouched.
    const initial = { currentUser: seed.users[0], channels: [], invites: [], threads: [], answers: [] };
    try {
      const diagrams = JSON.parse(storage.getItem('bndry_v2_custom_threads')) ?? [];
      const replies = JSON.parse(storage.getItem('bndry_v2_replies')) ?? {};
      initial.threads = diagrams.filter(t => seed.channels.some(c => c.project && c.id === t.channel))
        .map(t => ({ ...t, kind: 'R&D', status: 'Open' }));
      initial.answers = Object.entries(replies).flatMap(([thread, items]) =>
        items.map(item => ({ ...item, thread })));
    } catch { /* No usable legacy data. */ }
    return initial;
  }

  let data = read();
  function save(change) {
    const next = { ...data, ...change };
    try { storage.setItem(storageKey, JSON.stringify(next)); }
    catch { throw new Error('Could not save. Check available browser storage and try again.'); }
    data = next;
  }

  function view() {
    const { currentUser } = data;
    const channels = [...data.channels, ...seed.channels].map(c => ({
      ...c, members: [...c.members, ...data.invites.filter(i => i.channel === c.id).map(i => i.user)],
    })).filter(c => c.visibility === 'public' || c.members.includes(currentUser));
    const visible = new Set(channels.map(c => c.id));
    const threads = [...data.threads, ...seed.threads].filter(t => visible.has(t.channel)).map(t => {
      const answers = data.answers.filter(a => a.thread === t.id);
      return { ...t, replies: [...t.replies, ...answers], status: answers.length ? 'Answered' : t.status };
    });
    return { currentUser, channels, threads };
  }

  function channel(id) {
    const found = view().channels.find(c => c.id === id);
    if (!found) throw new Error('Channel unavailable.');
    return found;
  }

  function switchUser(currentUser) {
    if (!seed.users.includes(currentUser)) throw new Error('Unknown user.');
    save({ currentUser });
  }

  function createChannel({ name, description, visibility }) {
    const slug = required(name, 'a channel name', 40).replace(/^#/, '').toLowerCase().replace(/\s+/g, '-');
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error('Use letters, numbers and single hyphens.');
    if ([...data.channels, ...seed.channels].some(c => c.name === slug)) throw new Error('Choose another channel name.');
    if (!['public', 'private'].includes(visibility)) throw new Error('Choose public or private.');
    const created = { id: slug, name: slug, topic: required(description, 'a description', 200),
      visibility, members: [data.currentUser] };
    save({ channels: [created, ...data.channels] });
    return created;
  }

  function invite(id, value) {
    const c = channel(id);
    if (c.visibility !== 'private') throw new Error('Public channels are open to everyone.');
    const user = identity(value);
    if (c.members.includes(user)) throw new Error(user + ' is already a member.');
    save({ invites: [...data.invites, { channel: id, user }] });
    return user;
  }

  function ask(id, { title, body, kind }, graph) {
    channel(id);
    if (!kinds.includes(kind)) throw new Error('Choose a question kind.');
    const thread = {
      id: 'custom-' + crypto.randomUUID(), channel: id, author: data.currentUser,
      time: 'Local', title: required(title, 'a title', 160), summary: required(body, 'a question', 8000),
      kind, status: 'Open', replies: [], nodes: graph?.nodes || [], edges: graph?.edges || [],
    };
    save({ threads: [thread, ...data.threads] });
    return thread;
  }

  function answer(id, body, pinNodeId = '') {
    const thread = view().threads.find(t => t.id === id);
    if (!thread) throw new Error('Question unavailable.');
    const node = thread.nodes?.find(n => n.id === pinNodeId);
    const reply = {
      id: 'local-' + crypto.randomUUID(), thread: id, author: data.currentUser, time: 'Local',
      body: required(body, 'an answer', 8000), pinNodeId: node?.id, pinLabel: node?.label,
    };
    save({ answers: [...data.answers, reply] });
    return reply;
  }

  return { view, switchUser, createChannel, invite, ask, answer };
}
