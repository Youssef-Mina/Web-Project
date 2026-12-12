import { AuthService } from './auth.service';
import { EXPORT_ERROR, TRUNCATED_NOTE, downloadCsv, exportParams } from './csv-download';

const authWith = (response: () => Promise<Response>) => ({ apiFetch: vi.fn(response) }) as unknown as AuthService;

describe('csv download', () => {
  beforeEach(() => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('leaves page and limit-style paging out and keeps the filters', () => {
    expect(exportParams({ status: 'served', page: '3', q: '', from: '2026-12-01' })).toBe('?status=served&from=2026-12-01');
    expect(exportParams({ page: '2' })).toBe('');
  });

  it('downloads the file under the name the server gave', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const auth = authWith(async () => new Response('a,b', { headers: { 'Content-Disposition': 'attachment; filename="orders-2026-12-11.csv"' } }));
    const result = await downloadCsv(auth, '/api/v1/manager/orders/export.csv', 'orders.csv');
    expect(result).toEqual({ ok: true, note: '' });
    expect(click).toHaveBeenCalledOnce();
  });

  it('says so when the server cut the file at 10,000 rows', async () => {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const auth = authWith(async () => new Response('a', { headers: { 'X-Export-Truncated': 'true' } }));
    expect(await downloadCsv(auth, '/x', 'f.csv')).toEqual({ ok: true, note: TRUNCATED_NOTE });
  });

  it('shows the server\'s message for a bad filter and a plain one when offline', async () => {
    const bad = authWith(async () => Response.json({ error: 'status must be a comma list' }, { status: 400 }));
    expect(await downloadCsv(bad, '/x', 'f.csv')).toEqual({ ok: false, message: 'status must be a comma list' });
    const offline = authWith(async () => { throw new TypeError('offline'); });
    expect(await downloadCsv(offline, '/x', 'f.csv')).toEqual({ ok: false, message: EXPORT_ERROR });
  });
});
