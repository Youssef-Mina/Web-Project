import { photoProblem, sizedImage, sizedSrcset } from './image-url';

const URL1 = 'https://res.cloudinary.com/demo/image/upload/v1/qflip/r1/pic.jpg';

describe('dish photo urls', () => {
  it('adds auto format, auto quality and a square size', () => {
    expect(sizedImage(URL1, 88)).toBe(
      'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_fill,ar_1:1,w_88,dpr_1.0/v1/qflip/r1/pic.jpg',
    );
  });

  it('gives a 2x version for sharp phone screens', () => {
    expect(sizedSrcset(URL1, 88)).toContain('w_176');
  });

  it('leaves other urls alone', () => {
    expect(sizedImage('https://example.com/a.jpg', 88)).toBe('https://example.com/a.jpg');
  });

  it('checks type and size before uploading', () => {
    expect(photoProblem({ type: 'image/png', size: 1000 })).toBe('');
    expect(photoProblem({ type: 'image/gif', size: 1000 })).toMatch(/JPG, PNG or WebP/);
    expect(photoProblem({ type: 'image/png', size: 3 * 1024 * 1024 })).toMatch(/2 MB/);
  });
});
