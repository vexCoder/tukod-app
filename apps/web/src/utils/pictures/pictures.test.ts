import {describe, expect, it} from 'vite-plus/test';
import {
  MOST_BYTES,
  PictureRefusedError,
  picturesOf,
  readPicture,
  sizeOf,
  sourceOf,
} from './pictures';

describe('readPicture', () => {
  it('reads a PNG, JPEG, GIF or WebP as its type and its bytes in base64', async () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'shot.png', {
      type: 'image/png',
    });

    expect(await readPicture(file)).toEqual({
      mimeType: 'image/png',
      data: 'AQID',
    });
  });

  it('refuses another kind of picture, or one too big', async () => {
    const svg = new File(['<svg/>'], 'logo.svg', {type: 'image/svg+xml'});
    const big = new File([new Uint8Array(MOST_BYTES + 1)], 'huge.png', {
      type: 'image/png',
    });

    await expect(readPicture(svg)).rejects.toStrictEqual(
      new PictureRefusedError(
        'logo.svg isn’t a PNG, JPEG, GIF or WebP picture.',
      ),
    );
    await expect(readPicture(big)).rejects.toStrictEqual(
      new PictureRefusedError('huge.png is over 10 MB.'),
    );
  });
});

describe('picturesOf', () => {
  it('reads the pictures an event says it carried, leaving out anything else', () => {
    const shot = {mimeType: 'image/png', data: 'AQID'};

    expect(
      picturesOf({text: 'hi', images: [shot, {mimeType: 'image/png'}, 'x']}),
    ).toEqual([shot]);
    expect(picturesOf({text: 'hi'})).toEqual([]);
    expect(picturesOf({images: 'nope'})).toEqual([]);
  });
});

describe('sourceOf', () => {
  it('is the picture as a data URL', () => {
    expect(sourceOf({mimeType: 'image/png', data: 'AQID'})).toBe(
      'data:image/png;base64,AQID',
    );
  });
});

describe('sizeOf', () => {
  it('says a size in bytes, KB or MB', () => {
    expect(sizeOf(900)).toBe('900 B');
    expect(sizeOf(18_400)).toBe('18 KB');
    expect(sizeOf(1_240_000)).toBe('1.2 MB');
  });
});
