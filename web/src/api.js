let refreshing = null;
const NO_RETRY = ['/auth/login', '/auth/signup', '/auth/refresh'];

export async function api(path, options = {}, retried = false) {
  const { method = 'GET', body, form, blob } = options;
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: form ?? (body ? JSON.stringify(body) : undefined),
  });
  // The access token lasts 15 minutes; renew it once with the refresh cookie.
  if (res.status === 401 && !retried && !NO_RETRY.includes(path)) {
    refreshing ??= fetch('/api/auth/refresh', { method: 'POST' }).finally(() => { refreshing = null; });
    if ((await refreshing).ok) return api(path, options, true);
  }
  if (blob && res.ok) return res.blob();
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

// Local wall-clock time, the format the server schedules in.
export function localNow(addDays = 0) {
  const d = new Date(Date.now() + addDays * 86400000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
