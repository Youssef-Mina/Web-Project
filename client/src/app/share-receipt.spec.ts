import { shareLink } from './share-receipt';

describe('shareLink', () => {
  const url = 'https://example.test/orders/1/receipt?t=abc';

  it('uses the Web Share API when there is one', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn().mockResolvedValue(undefined);
    const result = await shareLink(url, 'Receipt', { share, clipboard: { writeText } } as unknown as Navigator);
    expect(result).toBe('shared');
    expect(share).toHaveBeenCalledWith({ title: 'Receipt', url });
    expect(writeText).not.toHaveBeenCalled();
  });

  it('copies the link when sharing is not available', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const result = await shareLink(url, 'Receipt', { clipboard: { writeText } } as unknown as Navigator);
    expect(result).toBe('copied');
    expect(writeText).toHaveBeenCalledWith(url);
  });

  it('does not copy when the guest closes the share sheet', async () => {
    const share = vi.fn().mockRejectedValue(new DOMException('closed', 'AbortError'));
    const writeText = vi.fn();
    const result = await shareLink(url, 'Receipt', { share, clipboard: { writeText } } as unknown as Navigator);
    expect(result).toBe('cancelled');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('falls back to copying when sharing fails', async () => {
    const share = vi.fn().mockRejectedValue(new Error('nope'));
    const writeText = vi.fn().mockResolvedValue(undefined);
    expect(await shareLink(url, 'Receipt', { share, clipboard: { writeText } } as unknown as Navigator)).toBe('copied');
  });

  it('reports failure when nothing works', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    expect(await shareLink(url, 'Receipt', { clipboard: { writeText } } as unknown as Navigator)).toBe('failed');
  });
});
