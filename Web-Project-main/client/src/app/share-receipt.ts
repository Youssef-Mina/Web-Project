/** "Share" on the receipt: the phone's share sheet if there is one, otherwise copy the link. */
export type ShareResult = 'shared' | 'copied' | 'cancelled' | 'failed';

export async function shareLink(
  url: string,
  title: string,
  nav: Pick<Navigator, 'share' | 'clipboard'> = navigator,
): Promise<ShareResult> {
  if (typeof nav.share === 'function') {
    try {
      await nav.share({ title, url });
      return 'shared';
    } catch (err) {
      // Closing the share sheet is not an error and must not fall through to copying.
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
    }
  }
  try {
    await nav.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'failed';
  }
}
