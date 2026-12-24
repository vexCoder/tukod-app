import {type ReactNode, useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {Composer} from '../chat/Composer';
import {Markdown} from '../chat/Markdown';
import {TextField} from '../forms/TextField';
import {ScopeFields, type ScopePlace, ScopeTable} from '../plan/ScopeTable';
import {TaggedText, TaskChip, TaskTagsProvider} from './TaskTags';

const TASKS = [
  {key: 'TUK-14', title: 'Sign out everywhere', color: 'gray'},
  {key: 'TUK-9', title: 'Find accounts by email', color: 'green'},
] as const;

/** Around `children`, TUK-14 and TUK-9, whose pages are at #/<key>. */
function Around({children}: {children: ReactNode}) {
  return (
    <TaskTagsProvider
      tasks={TASKS}
      linkTo={({key}) =>
        props => <a {...props} href={`#/${key}`} />}
    >
      {children}
    </TaskTagsProvider>
  );
}

const nine = () => page.getByRole('link', {name: 'TUK-9'});
const list = () => page.getByRole('listbox', {name: 'Tasks to tag'});
const options = () =>
  list()
    .getByRole('option')
    .elements()
    .map(option => option.textContent);

describe('a tag in a text', () => {
  it('is a link to the task with its colour and key, its title on hover', async () => {
    await render(
      <Around>
        <p>
          <TaggedText text="As #tuk-9 does, not #TUK-99." />
        </p>
      </Around>,
    );

    await expect.element(nine()).toHaveAttribute('href', '#/TUK-9');
    await expect
      .element(nine())
      .toHaveAttribute('title', 'Find accounts by email');
    expect(
      nine()
        .element()
        .querySelector('[data-color]')
        ?.getAttribute('data-color'),
    ).toBe('green');
    expect(page.getByRole('paragraph').element().textContent).toBe(
      'As TUK-9 does, not #TUK-99.',
    );
  });

  it('is one in Markdown too, but not in code or in the words of a link', async () => {
    await render(
      <Around>
        <Markdown text="**After #TUK-9** and `#TUK-14`, [see #TUK-14](https://x.dev)" />
      </Around>,
    );

    await expect.element(nine()).toBeVisible();
    await expect
      .element(page.getByRole('link', {name: 'TUK-14', exact: true}))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole('link', {name: 'see #TUK-14'}))
      .toHaveAttribute('href', 'https://x.dev');
  });

  it('is only its words where no tasks are around', async () => {
    await render(<Markdown text="After #TUK-9" />);
    await expect.element(page.getByText('After #TUK-9')).toBeVisible();
    await expect.element(nine()).not.toBeInTheDocument();
  });

  it('is one in what a scope changes, its notes and what is left out', async () => {
    await render(
      <Around>
        <ScopeTable
          places={[
            {
              scope: 'api',
              module: 'auth/',
              changes: 'As #TUK-9',
              impact: 'low',
              notes: '#TUK-9 reads it',
            },
          ]}
          leftOut="What #TUK-9 does"
        />
      </Around>,
    );
    await expect.poll(() => nine().elements().length).toBe(3);
  });
});

describe('TaskChip', () => {
  it('says where it is with its title, and comes off with its ×', async () => {
    const onRemove = vi.fn<() => void>();
    await render(<TaskChip task={TASKS[1]} note="Done" onRemove={onRemove} />);
    await expect
      .element(page.getByTitle('Find accounts by email · Done'))
      .toBeVisible();
    await page.getByRole('button', {name: 'Remove TUK-9'}).click();
    expect(onRemove).toHaveBeenCalledOnce();
  });
});

describe('a # in a field', () => {
  function Field({tags}: {tags?: boolean}) {
    const [value, setValue] = useState('');
    return (
      <TextField
        label="Overview"
        multiline
        tags={tags}
        value={value}
        onValueChange={setValue}
      />
    );
  }
  const field = () => page.getByRole('textbox', {name: 'Overview'});

  it('lists the tasks, narrows as more is typed, and puts the one picked in', async () => {
    await render(
      <Around>
        <Field tags />
      </Around>,
    );
    await field().click();
    await userEvent.keyboard('As #');
    await expect.element(list()).toBeVisible();
    expect(options()).toEqual([
      'TUK-14Sign out everywhere',
      'TUK-9Find accounts by email',
    ]);

    await userEvent.keyboard('acc');
    await expect.poll(options).toEqual(['TUK-9Find accounts by email']);
    await userEvent.keyboard('{Enter}');

    await expect.element(field()).toHaveValue('As #TUK-9 ');
    await expect.element(list()).not.toBeInTheDocument();
    await userEvent.keyboard('does');
    await expect.element(field()).toHaveValue('As #TUK-9 does');
  });

  it('is a plain # in a field that takes no tags', async () => {
    await render(
      <Around>
        <Field />
      </Around>,
    );
    await field().click();
    await userEvent.keyboard('As #{Enter}x');
    await expect.element(field()).toHaveValue('As #\nx');
    await expect.element(list()).not.toBeInTheDocument();
  });

  it('lists them in a message beside the agents an @ does', async () => {
    const onSend = vi.fn<(text: string) => void>();
    function Typed() {
      const [value, setValue] = useState('');
      return (
        <Composer
          status="idle"
          value={value}
          onValueChange={setValue}
          onSend={onSend}
          mentions={[{id: 'a', name: 'Build'}]}
        />
      );
    }
    await render(
      <Around>
        <Typed />
      </Around>,
    );
    await page.getByRole('textbox').click();
    await userEvent.keyboard('@{Enter}');
    await userEvent.keyboard('see #14');
    await expect.poll(options).toEqual(['TUK-14Sign out everywhere']);
    await userEvent.keyboard('{Enter}');
    await expect
      .element(page.getByRole('textbox'))
      .toHaveValue('@Build see #TUK-14 ');
    expect(onSend).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');
    expect(onSend.mock.calls[0]?.[0]).toBe('@Build see #TUK-14');
  });

  it('lists them in the notes of a scope, where Enter picks one before it saves', async () => {
    const onSubmit = vi.fn<() => void>();
    function Places() {
      const [places, setPlaces] = useState<ScopePlace[]>([
        {scope: 'api', module: 'a', changes: 'b', impact: 'low', notes: ''},
      ]);
      return (
        <form
          onSubmit={event => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <ScopeFields places={places} onPlacesChange={setPlaces} />
        </form>
      );
    }
    await render(
      <Around>
        <Places />
      </Around>,
    );
    const notes = page.getByRole('textbox', {name: 'Place 1, notes'});
    await notes.click();
    await userEvent.keyboard('#9');
    await expect.element(list()).toBeVisible();
    // Over the page: the lines around the field scroll, and don't cut it off.
    await expect
      .poll(() => {
        const box = list().element().getBoundingClientRect();
        const at = document.elementFromPoint(box.left + 20, box.bottom - 8);
        return list().element().contains(at);
      })
      .toBe(true);
    await expect
      .poll(
        () =>
          list().element().getBoundingClientRect().top -
          notes.element().getBoundingClientRect().bottom,
      )
      .toBeCloseTo(4, 0);
    await userEvent.keyboard('{Enter}');
    await expect.element(notes).toHaveValue('#TUK-9 ');
    expect(onSubmit).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledOnce();
  });
});
