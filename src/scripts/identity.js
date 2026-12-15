// Identity is a public @username plus a hidden email and phone number. No password.
// The browser and the server run these same functions, so both agree on what is valid.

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

// (312) 555-0199, 312-555-0199 and +1 312 555 0199 all name the same number once normalized.
export function normalizePhone(value) {
  const text = String(value ?? '').trim();
  if (!/^[+(\d][\d\s().-]{6,24}$/.test(text)) throw new Error('Enter a valid phone number. It stays hidden.');
  const raw = text.replace(/\D/g, '');
  const digits = raw.length === 11 && raw.startsWith('1') ? raw.slice(1) : raw;
  if (digits.length < 7 || digits.length > 15) throw new Error('Enter a valid phone number. It stays hidden.');
  return digits;
}

export function validateRegistration(input) {
  const keys = ['username', 'email', 'phone'];
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== keys.length || !keys.every(key => Object.hasOwn(input, key))) {
    throw new Error('Send a username, an email and a phone number.');
  }
  return {
    username: normalizeUsername(input.username),
    email: normalizeEmail(input.email),
    phone: normalizePhone(input.phone),
  };
}
