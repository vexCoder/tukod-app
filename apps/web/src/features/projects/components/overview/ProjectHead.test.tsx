import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {useProject} from '@/api/projects';
import type {FakeBackend} from '@/testing/fake-backend';
import {useProjectEditor} from '@/stores/project-editor';
import {renderComponent} from '@/testing/render-component';
import {useFacts} from '../../api/facts';
import {ABOUT_KEY} from '../../utils/overview/overview';
import {ProjectHead} from './ProjectHead';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

const REPO = 'W:\\work\\tukod';

/** The head over the project and its facts as the cache has them, as the overview gives them. */
function Head({projectId}: {projectId: string}) {
  const {data: project} = useProject(projectId);
  const {data: facts} = useFacts(projectId);
  return (
    <ProjectHead
      project={project!}
      about={facts.find(fact => fact.key === ABOUT_KEY)}
      factCount={facts.length}
    />
  );
}

/** tukod's head, once `seed` has given it its facts. */
async function openHead(
  seed?: (backend: FakeBackend, projectId: string) => Promise<unknown>,
) {
  let projectId = '';
  const mounted = await renderComponent(async b => {
    b.addRepo(REPO);
    projectId = b.addProject({name: 'tukod', path: REPO}).id;
    await seed?.(b, projectId);
    return {
      ui: <Head projectId={projectId} />,
      route: '/projects/$projectId/overview',
      path: `/projects/${projectId}/overview`,
    };
  });
  await expect
    .element(page.getByRole('heading', {name: 'tukod'}))
    .toBeVisible();
  return {...mounted, projectId};
}

/** What tukod is, as a fact labelled `label`, labelled `labelIds`. */
const about =
  (value: string, label = 'What it is', labelIds: string[] = []) =>
  (b: FakeBackend, projectId: string) =>
    b.api.projects.facts.setFact({
      projectId,
      key: ABOUT_KEY,
      label,
      value,
      labelIds,
    });

const editor = () => page.getByRole('form', {name: 'Edit the project'});
const more = () => page.getByRole('button', {name: 'Project actions'});

/** Edit project, from the menu at the end of the project's name. */
async function editProject() {
  await more().click();
  await page.getByRole('menuitem', {name: 'Edit project'}).click();
}
const nameField = () => editor().getByLabelText('Name');
const whatField = () => editor().getByLabelText('What it is');
const paths = (backend: FakeBackend) => backend.calls.map(c => c.path);

describe('ProjectHead', () => {
  it('shows its key, folder, and what it is, but no branch', async () => {
    await openHead(about('Runs coding agents on a board.'));

    await expect.element(page.getByText('TUK', {exact: true})).toBeVisible();
    await expect
      .element(page.getByText('dev', {exact: true}))
      .not.toBeInTheDocument();
    await expect.element(page.getByText(REPO, {exact: true})).toBeVisible();
    await expect
      .element(page.getByText('Runs coding agents on a board.'))
      .toBeVisible();
  });

  it('shows no “What it is” while nothing says so', async () => {
    await openHead();

    await expect.element(page.getByText('Folder')).toBeVisible();
    await expect.element(page.getByText('What it is')).not.toBeInTheDocument();
  });

  it('links to all its facts, counting them', async () => {
    const {projectId, history} = await openHead(async (b, id) => {
      await about('Runs coding agents on a board.')(b, id);
      await b.api.projects.facts.setFact({
        projectId: id,
        key: 'command.build',
        label: 'Build',
        value: 'pnpm build',
      });
    });

    await page.getByRole('link', {name: 'All 2 facts'}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/facts`);
  });

  it('calls its one fact the 1 fact', async () => {
    await openHead(about('Runs coding agents on a board.'));

    await expect
      .element(page.getByRole('link', {name: 'The 1 fact'}))
      .toBeVisible();
  });

  it('ends its name’s row with its menu: Edit project, then Remove project…', async () => {
    await openHead();

    const row = page
      .getByRole('heading', {name: 'tukod'})
      .element().parentElement!;
    expect(
      row.getBoundingClientRect().right -
        more().element().getBoundingClientRect().right,
    ).toBe(0);
    await more().click();

    expect(
      page
        .getByRole('menuitem')
        .elements()
        .map(item => item.textContent),
    ).toEqual(['Edit project', 'Remove project…']);
  });

  it('asks before removing the project, from its menu', async () => {
    const {backend} = await openHead();

    await more().click();
    await page.getByRole('menuitem', {name: 'Remove project…'}).click();

    await expect
      .element(page.getByRole('alertdialog', {name: 'Remove tukod?'}))
      .toBeVisible();
    expect(paths(backend)).not.toContain('projects.removeProject');
  });

  it('opens its editor when Edit project was chosen on the rail', async () => {
    const {projectId} = await openHead();

    useProjectEditor.getState().edit(projectId);

    await expect.element(nameField()).toHaveFocus();
    expect(useProjectEditor.getState().projectId).toBeNull();
  });

  it('opens its name and what it is to edit, the name focused', async () => {
    await openHead(about('Runs coding agents on a board.'));

    await editProject();

    await expect.element(nameField()).toHaveValue('tukod');
    await expect.element(nameField()).toHaveFocus();
    await expect
      .element(whatField())
      .toHaveValue('Runs coding agents on a board.');
    await expect
      .element(page.getByRole('heading', {name: 'tukod'}))
      .not.toBeInTheDocument();
  });

  it('saves nothing when nothing changed but for spaces', async () => {
    const {backend} = await openHead(about('Runs coding agents on a board.'));
    await editProject();

    await nameField().fill(' tukod ');
    await whatField().fill('Runs coding agents on a board.  ');
    await editor().getByRole('button', {name: 'Save'}).click();

    await expect.element(editor()).not.toBeInTheDocument();
    expect(paths(backend)).not.toContain('projects.updateProject');
    expect(paths(backend)).not.toContain('projects.facts.setFact');
    expect(paths(backend)).not.toContain('projects.facts.removeFact');
  });

  it('renames it without touching what it is', async () => {
    const {backend, projectId} = await openHead(
      about('Runs coding agents on a board.'),
    );
    await editProject();

    await nameField().fill('tukod app');
    await editor().getByRole('button', {name: 'Save'}).click();

    await expect
      .element(page.getByRole('heading', {name: 'tukod app'}))
      .toBeVisible();
    expect(
      backend.calls.filter(c => c.path === 'projects.updateProject'),
    ).toEqual([
      {
        path: 'projects.updateProject',
        input: {id: projectId, name: 'tukod app'},
      },
    ]);
    expect(paths(backend)).not.toContain('projects.facts.setFact');
  });

  it('keeps what it is’s own label and labels, saving its words trimmed', async () => {
    let api = '';
    const {backend, projectId} = await openHead(async (b, id) => {
      api = (await b.api.projects.labels.addLabel({projectId: id, name: 'api'}))
        .id;
      await about('Runs coding agents.', 'About it', [api])(b, id);
    });
    await editProject();

    await whatField().fill('  Runs coding agents on a board. ');
    await editor().getByRole('button', {name: 'Save'}).click();

    await expect.element(editor()).not.toBeInTheDocument();
    expect(
      backend.calls.filter(c => c.path === 'projects.facts.setFact'),
    ).toEqual([
      {
        path: 'projects.facts.setFact',
        input: {
          projectId,
          key: 'project.about',
          label: 'About it',
          value: 'Runs coding agents on a board.',
          labelIds: [api],
        },
      },
    ]);
    await expect
      .element(page.getByText('Runs coding agents on a board.'))
      .toBeVisible();
  });

  it('takes away what it is once its words are cleared', async () => {
    const {backend, projectId} = await openHead(
      about('Runs coding agents on a board.'),
    );
    await editProject();

    await whatField().fill('  ');
    await editor().getByRole('button', {name: 'Save'}).click();

    await expect.element(editor()).not.toBeInTheDocument();
    expect(
      backend.calls.filter(c => c.path === 'projects.facts.removeFact'),
    ).toEqual([
      {
        path: 'projects.facts.removeFact',
        input: {projectId, key: 'project.about'},
      },
    ]);
    expect(backend.facts).toEqual([]);
    await expect.element(page.getByText('What it is')).not.toBeInTheDocument();
  });

  it('saves nothing of what it is when the name is refused', async () => {
    const {backend} = await openHead();
    await editProject();

    await nameField().fill(' ');
    await whatField().fill('Runs coding agents on a board.');
    await editor().getByRole('button', {name: 'Save'}).click();

    await expect
      .element(editor().getByRole('alert'))
      .toHaveTextContent('A project needs a name.');
    await expect.element(nameField()).toBeInvalid();
    await expect.element(whatField()).not.toBeInvalid();
    expect(paths(backend)).not.toContain('projects.facts.setFact');
  });

  it('says why what it is was refused, under it, and keeps the editor open', async () => {
    const {backend, projectId} = await openHead();
    await editProject();
    backend.projects.splice(0, 1);

    await whatField().fill('Runs coding agents on a board.');
    await editor().getByRole('button', {name: 'Save'}).click();

    await expect
      .element(editor().getByRole('alert'))
      .toHaveTextContent(`There is no project "${projectId}".`);
    await expect.element(whatField()).toBeInvalid();
    await expect.element(nameField()).not.toBeInvalid();
  });

  it('forgets what was typed once Cancel gives up the edit', async () => {
    const {backend} = await openHead();
    await editProject();

    await nameField().fill('other');
    await editor().getByRole('button', {name: 'Cancel'}).click();
    await editProject();

    await expect.element(nameField()).toHaveValue('tukod');
    expect(paths(backend)).not.toContain('projects.updateProject');
  });
});
