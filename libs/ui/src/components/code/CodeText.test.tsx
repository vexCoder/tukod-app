import {describe, expect, it} from 'vite-plus/test';
import {render} from 'vitest-browser-react';
import {rgb, sameColor, styleOf} from '../../test-utils';
import type {CodeLine} from '../../utils/highlight';
import {CodeText} from './CodeText';

const LINE = "grant_type: 'refresh_token',";
const PARTS: CodeLine = [
  {text: 'grant_type: ', role: null},
  {text: "'refresh_token'", role: 'string'},
  {text: ',', role: null},
];

/** Each part drawn: its role, and its text. */
const drawn = (container: Element) =>
  [...container.querySelectorAll('span:not(:has(span))')].map(s => [
    s.hasAttribute('data-changed') ? 'changed' : s.getAttribute('data-role'),
    s.textContent,
  ]);

describe('CodeText', () => {
  it('draws each part in its role’s colour, the rest in the text’s own', async () => {
    const {container} = await render(
      <p className="text-fg">
        {(['key', 'string', 'fn', 'type', 'comment', null] as const).map(
          role => (
            <CodeText key={role} text="x" parts={[{text: 'x', role}]} />
          ),
        )}
      </p>,
    );

    expect(
      [...container.querySelectorAll('span')].map(s => styleOf(s).color),
    ).toEqual(
      ['#c4a2f5', '#7fd1a4', '#82b4ff', '#62cccc', '#9a9ba2', '#e6e6e8'].map(
        rgb,
      ),
    );
  });

  it('is plain without parts, or with those of what the line said before', async () => {
    const {container, rerender} = await render(<CodeText text={LINE} />);
    expect(drawn(container)).toEqual([[null, LINE]]);

    await rerender(<CodeText text={`${LINE} //`} parts={PARTS} />);

    expect(drawn(container)).toEqual([[null, `${LINE} //`]]);
  });

  it('brightens the part that changed, cutting through the parts around it', async () => {
    const {container} = await render(
      <CodeText
        text={LINE}
        parts={PARTS}
        mark={{from: 20, to: 26, color: '#4c8df6'}}
      />,
    );

    expect(drawn(container)).toEqual([
      [null, 'grant_type: '],
      ['string', "'refresh"],
      ['changed', '_token'],
      ['string', "'"],
      [null, ','],
    ]);
    const mark = container.querySelector('[data-changed]')!;
    expect(styleOf(mark).backgroundColor).toMatch(/\/ 0\.38\)$/);
    expect(styleOf(mark).color).toBe(rgb('#e6e6e8'));
  });

  it('dims a line that didn’t change, but for its comments', async () => {
    const {container} = await render(
      <CodeText
        text="a // b"
        parts={[
          {text: 'a ', role: null},
          {text: '// b', role: 'comment'},
        ]}
        dim
      />,
    );

    expect(
      [...container.querySelectorAll('span')].map(s => styleOf(s).opacity),
    ).toEqual(['0.72', '1']);
    expect(sameColor(styleOf(container).color, '#000000')).toBe(true);
  });
});
