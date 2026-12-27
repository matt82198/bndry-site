export function normalizeUsername(value) {
  const name = String(value ?? '').trim().toLowerCase();
  const handle = name.startsWith('@') ? name : '@' + name;
  if (!/^@[a-z0-9][a-z0-9_.-]{1,31}$/.test(handle)) {
    throw new Error('Use a username like @river (2 to 32 letters, numbers, dots, dashes or underscores).');
  }
  return handle;
}

export function normalizeEmail(value) {
  const email = String(value ?? '').trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)*\.[^\s@.]{2,}$/.test(email)) {
    throw new Error('Enter a valid email address. It stays hidden.');
  }
  return email;
}

export function validateRegistration(input) {
  const keys = ['username', 'email', 'recovery'];
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== keys.length || !keys.every(key => Object.hasOwn(input, key))) {
    throw new Error('Send a username, an email and a recovery key.');
  }
  if (typeof input.recovery !== 'string' || !/^[a-f0-9]{32}$/.test(input.recovery)) {
    throw new Error('Use your 32-character recovery key.');
  }
  return {
    username: normalizeUsername(input.username),
    email: normalizeEmail(input.email),
    recovery: input.recovery,
  };
}
