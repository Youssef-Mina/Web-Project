import { AuthService } from './auth.service';

export const EXPORT_ERROR = 'Could not export. Check your connection and try again.';
export const TRUNCATED_NOTE = 'The file has the first 10,000 rows. Narrow the filters to get the rest.';
const TIMEOUT_MS = 60_000;

/** Params for an export URL: only non-empty values, never page or limit (the file has every match). */
export function exportParams(filters: Record<string, string | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value && key !== 'page') params.set(key, value);
  const text = params.toString();
  return text ? `?${text}` : '';
}

/** The name the server suggests in Content-Disposition, or the fallback. */
export function fileNameOf(response: Response, fallback: string): string {
  const match = /filename="([^"\\/]+)"/.exec(response.headers.get('Content-Disposition') ?? '');
  return match ? match[1] : fallback;
}

/**
 * Fetches a CSV with the login cookie and hands it to the browser as a download.
 * Never throws. -> { ok: true, note } (note is set when the server cut the file) or { ok: false, message }.
 */
export async function downloadCsv(
  auth: AuthService,
  url: string,
  fallbackName: string,
): Promise<{ ok: true; note: string } | { ok: false; message: string }> {
  try {
    const response = await auth.apiFetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
      const message = response.status < 500 && typeof body?.error === 'string' && body.error ? body.error : EXPORT_ERROR;
      return { ok: false, message };
    }
    const blob = await response.blob();
    const link = document.createElement('a');
    const href = URL.createObjectURL(blob);
    link.href = href;
    link.download = fileNameOf(response, fallbackName);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 10_000);
    return { ok: true, note: response.headers.get('X-Export-Truncated') === 'true' ? TRUNCATED_NOTE : '' };
  } catch {
    return { ok: false, message: EXPORT_ERROR };
  }
}
