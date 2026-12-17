import { describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError } from './client.js';

const json = (status: number, body: unknown = {}) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status });

describe('ApiClient', () => {
  it('sends the CSRF header, same-origin credentials and no token of its own', async () => {
    const f = vi.fn().mockResolvedValue(json(200, { boards: [] }));
    await new ApiClient(f).boards();
    const [, init] = f.mock.calls[0] as [string, RequestInit];
    expect(init.credentials).toBe('same-origin');
    expect((init.headers as Record<string, string>)['X-Requested-With']).toBe('lienzo');
    expect(JSON.stringify(init)).not.toMatch(/authorization|bearer/i);
  });

  it('refreshes once and retries after a 401', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(json(401, { error: 'unauthorized' }))
      .mockResolvedValueOnce(json(204))
      .mockResolvedValueOnce(json(200, { boards: [] }));
    const result = await new ApiClient(f).boards();
    expect(result).toEqual({ boards: [] });
    expect(f.mock.calls.map((c) => c[0] as string)).toEqual([
      '/api/boards',
      '/api/auth/refresh',
      '/api/boards',
    ]);
  });

  it('shares one refresh between concurrent 401s (a second use would look like token theft)', async () => {
    let refreshes = 0;
    const f = vi.fn((path: string) => {
      if (path === '/api/auth/refresh') {
        refreshes += 1;
        return Promise.resolve(json(204));
      }
      const first = f.mock.calls.filter((c) => c[0] === path).length === 1;
      return Promise.resolve(first ? json(401) : json(200, { boards: [] }));
    });
    const client = new ApiClient(f as unknown as typeof fetch);
    await Promise.all([client.boards(), client.board('a'), client.request('GET', '/api/other')]);
    expect(refreshes).toBe(1);
  });

  it('reports a lost session when the refresh fails', async () => {
    const f = vi.fn().mockResolvedValue(json(401));
    const client = new ApiClient(f);
    const lost = vi.fn();
    client.onSessionLost = lost;
    await expect(client.boards()).rejects.toBeInstanceOf(ApiError);
    expect(lost).toHaveBeenCalledOnce();
  });

  it('does not try to refresh on failed logins', async () => {
    const f = vi.fn().mockResolvedValue(json(401, { error: 'invalid_credentials' }));
    await expect(new ApiClient(f).login({ email: 'a@b.co', password: 'x' })).rejects.toMatchObject({
      status: 401,
      code: 'invalid_credentials',
    });
    expect(f).toHaveBeenCalledOnce();
  });
});
