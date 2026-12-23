/** One small client for both apps. The website sends its cookie; the phone app sends a token. */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public detail: Record<string, unknown> = {}) {
    super(message);
  }
  get offline() {
    return this.status === 0;
  }
}

type Options = { base: string; token?: () => string | null; onSignedOut?: () => void };

export function makeApi({ base, token, onSignedOut }: Options) {
  async function call<T>(method: string, path: string, body?: unknown, key?: string): Promise<T> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    // The same key on a retry makes the server repeat its first answer instead of doing the work twice.
    if (key) headers['Idempotency-Key'] = key;
    const t = token?.();
    if (t) headers.Authorization = `Bearer ${t}`;
    let res: Response;
    try {
      res = await fetch(base + path, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: token ? 'omit' : 'same-origin',
      });
    } catch {
      throw new ApiError(0, 'offline', "Can't reach Cleo right now.");
    }
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // A proxy in front of a sleeping server answers in HTML, not JSON.
      throw new ApiError(res.ok ? 0 : res.status, 'unreadable', "Cleo isn't answering properly. Try again in a moment.");
    }
    if (!res.ok) {
      if (res.status === 401 && path !== '/auth/login') onSignedOut?.();
      throw new ApiError(res.status, data?.code ?? 'error', data?.message ?? 'Something went wrong. Try again.', data?.detail ?? {});
    }
    return data as T;
  }
  return {
    get: <T>(path: string) => call<T>('GET', path),
    post: <T = any>(path: string, body?: unknown, key?: string) => call<T>('POST', path, body, key),
    put: <T = any>(path: string, body?: unknown) => call<T>('PUT', path, body),
    patch: <T = any>(path: string, body?: unknown) => call<T>('PATCH', path, body),
    del: <T = any>(path: string) => call<T>('DELETE', path),
  };
}
export type Api = ReturnType<typeof makeApi>;

/** Good enough to tell requests apart. It protects against double taps, not attackers. */
export const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
