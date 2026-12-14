export const kinds = ['Unsolved', 'Theory', 'R&D', 'Starter'];
export const storageKey = 'bndry.forum.v1';
export const critiqueTags = Object.freeze({
  'P1-BYPASS': 'crimson', 'ARCH-FIX': 'amber', BENCHMARK: 'cyan', VERIFIED: 'emerald',
});
const reactionKeys = ['fire', 'target', 'test'];

function welcome(node) {
  return {
    id: 'welcome-' + crypto.randomUUID(), author: '@acr-bot', role: 'auto-triage',
    avatar: 'AC', time: 'Local', pinNodeId: node.id, pinLabel: node.label,
    verdict: 'READY', verdictTone: 'cyan',
    body: 'Diagram live! Click any node on the canvas above to pin a failure mode, latency budget, or trust-boundary critique.',
    code: '', reactions: { fire: 1, target: 1, test: 0 },
  };
}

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
  let snapshot;
  function read() {
    try {
      snapshot = storage.getItem(storageKey);
      const data = JSON.parse(snapshot);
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

  // Assign IDs before filtering. The next successful save persists them even
  // when reset removes an earlier reply from a legacy array.
  data.answers = data.answers.map((a, i) => ({ ...a, id: a.id || 'legacy-answer-' + i }));
  data.threads = data.threads.map(t => ({
    ...t,
    replies: (t.replies ?? []).map((r, i) => ({ ...r, id: r.id || 'legacy-reply-' + i })),
  }));
  if (!Array.isArray(data.reactions)) data.reactions = [];

  function save(change) {
    const next = { ...data, ...change };
    const serialized = JSON.stringify(next);
    // Another tab may have changed the current user or room membership.
    let stored;
    try { stored = storage.getItem(storageKey); }
    catch { throw new Error('Could not save. Browser storage is unavailable.'); }
    if (stored !== snapshot) {
      throw new Error('The forum changed in another tab. Reload before saving.');
    }
    try { storage.setItem(storageKey, serialized); }
    catch { throw new Error('Could not save. Check available browser storage and try again.'); }
    snapshot = serialized;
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
      const replies = [...t.replies, ...answers].map(reply => {
        const toggles = data.reactions.filter(r => r.thread === t.id && r.reply === reply.id);
        const reactions = {};
        const reacted = {};
        for (const key of reactionKeys) {
          const matching = toggles.filter(r => r.key === key);
          reactions[key] = (reply.reactions?.[key] ?? 0) + matching.length;
          reacted[key] = matching.some(r => r.user === currentUser);
        }
        return { ...reply, reactions, reacted };
      });
      const answered = answers.some(a => a.author !== '@acr-bot');
      return { ...t, replies, status: answered ? 'Answered' : t.status };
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
      kind, status: 'Open', replies: graph?.nodes?.length ? [welcome(graph.nodes[0])] : [],
      nodes: graph?.nodes || [], edges: graph?.edges || [],
    };
    save({ threads: [thread, ...data.threads] });
    return thread;
  }

  function question(id) {
    const thread = view().threads.find(t => t.id === id);
    if (!thread) throw new Error('Question unavailable.');
    return thread;
  }

  function answer(id, body, pinNodeId = '', { verdict, code } = {}) {
    const thread = question(id);
    const node = thread.nodes?.find(n => n.id === pinNodeId);
    if (pinNodeId && !node) throw new Error('Choose a node on this diagram.');
    if (verdict && !Object.hasOwn(critiqueTags, verdict)) throw new Error('Choose a critique tag.');
    const reply = {
      id: 'local-' + crypto.randomUUID(), thread: id, author: data.currentUser, time: 'Local',
      body: required(body, 'an answer', 8000), pinNodeId: node?.id, pinLabel: node?.label,
    };
    if (verdict) Object.assign(reply, { verdict, verdictTone: critiqueTags[verdict] });
    if (code?.trim()) reply.code = required(code, 'a code example', 8000);
    save({ answers: [...data.answers, reply] });
    return reply;
  }

  function toggleReaction(threadId, replyId, key) {
    const thread = question(threadId);
    if (!thread.replies.some(r => r.id === replyId)) throw new Error('Reply unavailable.');
    if (!reactionKeys.includes(key)) throw new Error('Choose a reaction.');
    const user = data.currentUser;
    const remaining = data.reactions.filter(r =>
      !(r.user === user && r.thread === threadId && r.reply === replyId && r.key === key));
    const pressed = remaining.length === data.reactions.length;
    if (pressed) remaining.push({ user, thread: threadId, reply: replyId, key });
    save({ reactions: remaining });
    return pressed;
  }

  function resetLocal(channelId) {
    channel(channelId);
    const user = data.currentUser;
    const room = new Map(view().threads.filter(t => t.channel === channelId).map(t => [t.id, t]));
    const threads = data.threads.filter(t => {
      if (!room.has(t.id) || t.author !== user) return true;
      return room.get(t.id).replies.some(r => r.author !== user && r.author !== '@acr-bot');
    }).map(t => room.has(t.id) ? { ...t, replies: t.replies.filter(r => r.author !== user) } : t);
    const answers = data.answers.filter(a => !room.has(a.thread) || a.author !== user);
    // Prune toggles on deleted replies, keeping other users' toggles on surviving replies.
    const kept = new Map([...seed.threads, ...threads].map(t => [t.id, new Set(t.replies.map(r => r.id))]));
    for (const a of answers) kept.get(a.thread)?.add(a.id);
    const reactions = data.reactions.filter(r => !room.has(r.thread) ||
      (r.user !== user && kept.get(r.thread)?.has(r.reply)));
    save({ threads, answers, reactions });
  }

  return { view, switchUser, createChannel, invite, ask, answer, toggleReaction, resetLocal };
}
