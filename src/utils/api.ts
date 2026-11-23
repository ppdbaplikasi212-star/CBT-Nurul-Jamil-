// In-memory auth token store (never persists auth JWTs to localStorage/sessionStorage)
let studentBearerToken: string | null = null;
let adminBearerToken: string | null = null;

export function setStudentToken(token: string | null) {
  studentBearerToken = token;
}

export function setAdminToken(token: string | null) {
  adminBearerToken = token;
}

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

interface RequestOptions extends RequestInit {
  scope?: 'public' | 'student' | 'admin';
}

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { scope = 'public', headers: rawHeaders, ...rest } = options;
  const headers = new Headers(rawHeaders || {});

  headers.set('X-Requested-With', 'CBT-App');
  if (rest.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (scope === 'student' && studentBearerToken) {
    headers.set('Authorization', `Bearer ${studentBearerToken}`);
  } else if (scope === 'admin' && adminBearerToken) {
    headers.set('Authorization', `Bearer ${adminBearerToken}`);
  }

  const response = await fetch(path, {
    ...rest,
    headers,
    credentials: 'include',
  });

  const text = await response.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = { error: text };
    }
  }

  if (!response.ok) {
    throw new ApiError(
      String(data.error || `Permintaan gagal (${response.status})`),
      response.status,
      typeof data.code === 'string' ? data.code : undefined
    );
  }

  return data as T;
}
