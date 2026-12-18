const BASE_HEADERS = { 'X-Requested-With': 'lienzo' } as const;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`${String(status)} ${code}`);
  }
}

export interface User {
  id: string;
  email: string;
  displayName: string;
}
export type Role = 'owner' | 'editor' | 'viewer';
export interface BoardSummary {
  id: string;
  name: string;
  role: Role;
  createdAt: string;
}

export interface VersionSummary {
  id: string;
  label: string;
  auto: boolean;
  objectCount: number;
  createdAt: string;
  createdBy: string | null;
}

type Fetch = typeof fetch;

/**
 * Thin fetch wrapper. Sessions live in HttpOnly cookies, so nothing secret is ever visible here.
 * A 401 triggers one refresh; concurrent callers share that single refresh, because the server
 * treats a second use of the same refresh token as theft and ends the session.
 */
export class ApiClient {
  private refreshing: Promise<boolean> | null = null;
  onSessionLost: (() => void) | null = null;

  constructor(private readonly doFetch: Fetch = (...args) => fetch(...args)) {}

  private async raw(method: string, path: string, body?: unknown): Promise<Response> {
    return this.doFetch(path, {
      method,
      credentials: 'same-origin',
      // Fastify rejects a JSON content type with an empty body, so only send it with a body.
      headers:
        body === undefined ? BASE_HEADERS : { ...BASE_HEADERS, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  refresh(): Promise<boolean> {
    this.refreshing ??= this.raw('POST', '/api/auth/refresh')
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        this.refreshing = null;
      });
    return this.refreshing;
  }

  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res = await this.raw(method, path, body);
    if (res.status === 401 && !path.startsWith('/api/auth/')) {
      if (await this.refresh()) {
        res = await this.raw(method, path, body);
      } else {
        this.onSessionLost?.();
      }
    }
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new ApiError(res.status, data.error ?? 'error');
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  me = () => this.request<{ user: User }>('GET', '/api/auth/me');
  register = (b: { email: string; displayName: string; password: string }) =>
    this.request<{ user: User }>('POST', '/api/auth/register', b);
  login = (b: { email: string; password: string }) =>
    this.request<{ user: User }>('POST', '/api/auth/login', b);
  logout = () => this.request<undefined>('POST', '/api/auth/logout');
  boards = () => this.request<{ boards: BoardSummary[] }>('GET', '/api/boards');
  board = (id: string) => this.request<{ board: BoardSummary }>('GET', `/api/boards/${id}`);
  createBoard = (name: string) =>
    this.request<{ board: BoardSummary }>('POST', '/api/boards', { name });
  createInvite = (boardId: string, role: 'editor' | 'viewer', expiresInHours: number) =>
    this.request<{ token: string }>('POST', `/api/boards/${boardId}/invites`, {
      role,
      expiresInHours,
    });
  redeemInvite = (token: string) =>
    this.request<{ board: { id: string } }>('POST', '/api/invites/redeem', { token });
  versions = (boardId: string) =>
    this.request<{ versions: VersionSummary[] }>('GET', `/api/boards/${boardId}/versions`);
  createVersion = (boardId: string, label: string) =>
    this.request<unknown>('POST', `/api/boards/${boardId}/versions`, { label });
  restoreVersion = (boardId: string, versionId: string) =>
    this.request<undefined>('POST', `/api/boards/${boardId}/versions/${versionId}/restore`);
  deleteVersion = (boardId: string, versionId: string) =>
    this.request<undefined>('DELETE', `/api/boards/${boardId}/versions/${versionId}`);
  exportAccount = () => this.request<unknown>('GET', '/api/account/export');
  deleteAccount = (password: string) =>
    this.request<undefined>('POST', '/api/account/delete', { password });
  wsTicket = (boardId: string) =>
    this.request<{ ticket: string; role: Role }>('POST', `/api/boards/${boardId}/ws-ticket`);
}

export const api = new ApiClient();
