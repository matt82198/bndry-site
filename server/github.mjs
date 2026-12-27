// No scopes requested. Use the immutable GitHub ID, never an email or login match.
export async function githubIdentity({ code, verifier }, { clientId, secret, request = fetch }) {
  if (!clientId || !secret || !/^[a-zA-Z0-9_-]{1,256}$/.test(code ?? '') ||
      !/^[a-zA-Z0-9_-]{43,128}$/.test(verifier ?? '')) throw Error('Invalid authorization');
  const exchange = await request('https://github.com/login/oauth/access_token', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: { Accept: 'application/json' },
    body: new URLSearchParams({ client_id: clientId, client_secret: secret, code,
      code_verifier: verifier, redirect_uri: 'https://bndry.dev/' }),
  });
  if (!exchange.ok) throw Error('Authorization failed');
  const { access_token } = await exchange.json();
  if (!access_token) throw Error('Authorization failed');
  const response = await request('https://api.github.com/user', {
    headers: { Authorization: 'Bearer ' + access_token, Accept: 'application/vnd.github+json' },
    redirect: 'error', signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error('Profile unavailable');
  const { id, login } = await response.json();
  if (!Number.isSafeInteger(id) || id <= 0 || !/^[a-z0-9-]{1,39}$/i.test(login)) throw Error('Invalid profile');
  return { id: String(id), login: login.toLowerCase() };
}
