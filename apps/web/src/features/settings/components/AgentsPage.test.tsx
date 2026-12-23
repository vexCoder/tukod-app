import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {AgentsPage} from './AgentsPage';

/** The Agents page, once `seed` has set the backend's coding agents. */
async function openPage(seed?: (backend: FakeBackend) => void) {
  const mounted = await renderComponent(backend => {
    seed?.(backend);
    return <AgentsPage />;
  });
  await expect
    .element(page.getByRole('list', {name: 'Coding agents'}))
    .toBeVisible();
  return mounted;
}

const rows = () => page.getByRole('listitem');
const row = (name: string) => rows().filter({hasText: name});
/** A coding agent opened in place. */
const opened = (name: string) => page.getByRole('region', {name});
const select = (name: string) => page.getByRole('combobox', {name});
const save = () => page.getByRole('button', {name: 'Save'});
const inputsOf = (backend: FakeBackend, path: string) =>
  backend.calls.filter(c => c.path === path).map(c => c.input);

/** Opens the agent's row in place. */
async function open(name: string) {
  await page.getByRole('button', {name, exact: true}).click();
  await expect.element(opened(name)).toBeVisible();
}

async function choose(label: string, option: string) {
  await select(label).click();
  await page.getByRole('option', {name: option, exact: true}).click();
  await expect.element(page.getByRole('listbox')).not.toBeInTheDocument();
}

describe('AgentsPage', () => {
  it('lists Claude Code, then Antigravity, each with its defaults in a line and whether it is signed in', async () => {
    await openPage(b => {
      Object.assign(b.codingAgents[0]!.defaults, {
        mode: 'auto',
        model: 'opus',
        effort: 'high',
        autoCompact: 400_000,
      });
      Object.assign(b.codingAgents[1]!.defaults, {
        mode: 'accept-edits',
        model: 'gemini-4-neon',
        effort: 'high',
      });
    });

    expect(
      rows()
        .elements()
        .map(r => r.textContent),
    ).toEqual([
      'Claude CodeAuto mode · Opus · High effort · auto-compact at 400KSigned in',
      'AntigravityAccept edits · Gemini 4 Neon · High thinking · always compactsSigned in',
    ]);
    // Each by its own logo.
    expect(
      rows()
        .elements()
        .map(r => r.querySelector('img')?.dataset['agent']),
    ).toEqual(['claude-code', 'antigravity']);
    await expect.element(select('Model')).not.toBeInTheDocument();
  });

  it('says which agent isn’t signed in, and which isn’t installed', async () => {
    await openPage(b => {
      b.signOut('claude-code');
      Object.assign(b.codingAgents[1]!, {
        status: 'missing',
        problem: 'spawn agy ENOENT',
        options: null,
        readAt: null,
        version: null,
      });
    });

    await expect
      .element(row('Claude Code'))
      .toMatchTextContent(/Not signed in$/);
    await expect
      .element(row('Antigravity'))
      .toMatchTextContent(/Not installed$/);
  });

  it('opens a row in place, one at a time, and closes it again from its name', async () => {
    await openPage(b => {
      b.codingAgents[0]!.readAt = new Date(Date.now() - 2 * 60_000 - 5_000);
    });

    await open('Claude Code');

    await expect
      .element(opened('Claude Code'))
      .toMatchTextContent(
        /^Claude Codeclaude-agent-acpoptions read 2m agoSigned in/,
      );
    await expect.element(select('Model')).toBeVisible();
    await open('Antigravity');
    await expect.element(opened('Claude Code')).not.toBeInTheDocument();
    await expect
      .element(opened('Antigravity'))
      .toMatchTextContent(/^Antigravityagy/);
    await page
      .getByRole('button', {name: 'Antigravity', expanded: true})
      .click();
    await expect.element(opened('Antigravity')).not.toBeInTheDocument();
  });

  it('shows Claude Code’s defaults in its own words, with no Default to pick', async () => {
    await openPage(b => {
      Object.assign(b.codingAgents[0]!.defaults, {mode: 'auto', model: 'opus'});
    });
    await open('Claude Code');

    await expect.element(select('Mode')).toHaveTextContent('Auto');
    await expect.element(select('Model')).toHaveTextContent('Opus');
    // What nobody picked is on Auto, and Auto can be picked again.
    await expect.element(select('Effort')).toHaveTextContent('Auto');
    await expect.element(select('Auto-compact')).toHaveTextContent('Auto');
    await select('Mode').click();
    expect(
      page
        .getByRole('option')
        .elements()
        .map(e => e.textContent),
    ).toEqual(['Ask', 'Accept edits', 'Plan', 'Auto', 'Bypass permissions']);
    await page.getByRole('option', {name: 'Auto'}).click();
    await expect.element(page.getByRole('listbox')).not.toBeInTheDocument();
    await select('Auto-compact').click();
    expect(
      page
        .getByRole('option')
        .elements()
        .map(e => e.textContent),
    ).toEqual(['Auto', '1M', '500K', '400K', '300K', '200K', '100K', 'Off']);
  });

  it('shows auto-compact off once it is turned off', async () => {
    await openPage(b => {
      b.codingAgents[0]!.defaults.autoCompact = 'off';
    });
    await open('Claude Code');

    await expect.element(select('Auto-compact')).toHaveTextContent('Off');
  });

  it('says where Claude Code’s options come from', async () => {
    await openPage();
    await open('Claude Code');

    await expect
      .element(
        opened('Claude Code').getByText(
          'Options read from Claude Code. Chats and named agents start from these, and each can pick its own. Auto-compact is fixed when a chat or agent starts.',
        ),
      )
      .toBeVisible();
  });

  it('calls Antigravity’s effort its thinking level, and shows its auto-compact as always on, with nothing to set', async () => {
    await openPage();
    await open('Antigravity');

    await select('Thinking level').click();
    expect(
      page
        .getByRole('option')
        .elements()
        .map(e => e.textContent),
    ).toEqual(['Auto', 'Low', 'Medium', 'High', 'Extra']);
    await page.getByRole('option', {name: 'High'}).click();
    await expect.element(page.getByRole('listbox')).not.toBeInTheDocument();
    await expect.element(select('Auto-compact')).not.toBeInTheDocument();
    await expect
      .element(opened('Antigravity'))
      .toMatchTextContent(/Auto-compactAlways onit always compacts/);
    await expect
      .element(
        opened('Antigravity').getByText(
          "Options read from your Antigravity account. Chats and named agents start from these, and each can pick its own. Antigravity always compacts, so Auto-compact can't be turned off.",
        ),
      )
      .toBeVisible();
  });

  it('saves only the defaults changed, on Save, and closes', async () => {
    const {backend} = await openPage(b => {
      b.codingAgents[0]!.defaults.mode = 'auto';
    });
    await open('Claude Code');

    await choose('Model', 'Sonnet');
    await choose('Auto-compact', '300K');
    expect(inputsOf(backend, 'codingAgents.setDefaults')).toEqual([]);
    await save().click();

    await expect.element(opened('Claude Code')).not.toBeInTheDocument();
    expect(inputsOf(backend, 'codingAgents.setDefaults')).toEqual([
      {agent: 'claude-code', model: 'sonnet', autoCompact: 300_000},
    ]);
    expect(backend.codingAgents[0]!.defaults).toEqual({
      mode: 'auto',
      model: 'sonnet',
      effort: null,
      autoCompact: 300_000,
    });
    await expect
      .element(row('Claude Code'))
      .toMatchTextContent(
        /Auto mode · Sonnet · Auto effort · auto-compact at 300K/,
      );
  });

  it('saves nothing when nothing changed, and Cancel drops what was picked', async () => {
    const {backend} = await openPage();
    await open('Claude Code');
    await save().click();
    await expect.element(opened('Claude Code')).not.toBeInTheDocument();

    await open('Claude Code');
    await choose('Model', 'Haiku');
    await page.getByRole('button', {name: 'Cancel'}).click();

    await expect.element(opened('Claude Code')).not.toBeInTheDocument();
    expect(inputsOf(backend, 'codingAgents.setDefaults')).toEqual([]);
    await open('Claude Code');
    await expect.element(select('Model')).toHaveTextContent('Auto');
  });

  it('starts every setting on Auto, and goes back to it for an agent with no Auto of its own', async () => {
    const {backend} = await openPage(b => {
      b.codingAgents[1]!.defaults.model = 'gemini-4-neon';
    });
    await open('Claude Code');
    for (const name of ['Mode', 'Model', 'Effort', 'Auto-compact']) {
      await expect.element(select(name)).toHaveTextContent('Auto');
    }
    await open('Antigravity');
    await expect.element(select('Mode')).toHaveTextContent('Auto');
    await expect.element(select('Thinking level')).toHaveTextContent('Auto');

    await choose('Model', 'Auto');
    await save().click();

    await expect.element(opened('Antigravity')).not.toBeInTheDocument();
    expect(inputsOf(backend, 'codingAgents.setDefaults')).toEqual([
      {agent: 'antigravity', model: null},
    ]);
  });

  it('asks the agent again what it offers', async () => {
    const {backend} = await openPage(b => {
      b.codingAgents[0]!.readAt = new Date(Date.now() - 60 * 60_000);
    });
    await open('Claude Code');
    await expect
      .element(opened('Claude Code'))
      .toMatchTextContent(/options read 1h ago/);

    await page
      .getByRole('button', {name: "Read Claude Code's options again"})
      .click();

    await expect
      .element(opened('Claude Code'))
      .toMatchTextContent(/options read just now/);
    // Read once as it opened, then afresh.
    expect(inputsOf(backend, 'codingAgents.listAgents')).toEqual([
      {},
      {fresh: true},
    ]);
  });

  it('says to log in while the agent isn’t signed in, then checks again', async () => {
    const {backend} = await openPage(b => {
      Object.assign(b.codingAgents[1]!, {
        status: 'login',
        problem: 'Authentication required',
        options: null,
        readAt: null,
      });
    });
    await open('Antigravity');

    await expect
      .element(opened('Antigravity'))
      .toHaveTextContent(
        "AntigravityagyNot signed inLog in to Antigravity firstAntigravity isn't logged in on this computer, or its login expired. Until you log in, chats and agents can't use Antigravity.Log inCheck again",
      );
    await expect.element(save()).not.toBeInTheDocument();
    Object.assign(backend.codingAgents[1]!, {
      status: 'ready',
      problem: null,
      options: structuredClone(backend.codingAgents[0]!.options),
      readAt: new Date(),
    });
    await page.getByRole('button', {name: 'Check again'}).click();

    await expect.element(select('Model')).toBeVisible();
    await expect.element(opened('Antigravity')).toMatchTextContent(/Signed in/);
    // Read once as it opened, then afresh.
    expect(inputsOf(backend, 'codingAgents.listAgents')).toEqual([
      {},
      {fresh: true},
    ]);
  });

  it('says the agent isn’t installed, naming its command-line tool', async () => {
    await openPage(b => {
      Object.assign(b.codingAgents[1]!, {
        status: 'missing',
        problem: 'spawn agy ENOENT',
        options: null,
        readAt: null,
        version: null,
      });
    });
    await open('Antigravity');

    await expect
      .element(opened('Antigravity'))
      .toHaveTextContent(
        "AntigravityagyNot installedAntigravity isn't installedtukod runs Antigravity through its command-line tool, agy, and couldn't find it on this computer. Install Antigravity, then check again.Check again",
      );
  });

  it('keeps a model no longer offered, in orange, saying what is used instead', async () => {
    await openPage(b => {
      b.codingAgents[0]!.defaults.model = 'claude-fable-4';
    });
    await open('Claude Code');

    await expect
      .element(select('Model'))
      .toHaveTextContent('claude-fable-4 · no longer offered');
    expect(getComputedStyle(select('Model').element()).borderBottomColor).toBe(
      'rgb(229, 115, 79)',
    );
    await expect
      .element(
        opened('Claude Code').getByText(
          "Claude Code doesn't offer claude-fable-4 any more. Chats and agents left on Default use Auto until you pick another.",
        ),
      )
      .toBeVisible();
    await choose('Model', 'Opus');
    await expect
      .element(opened('Claude Code'))
      .toMatchTextContent(/Options read from Claude Code\./);
  });

  describe('logging out', () => {
    const dialog = () => page.getByRole('alertdialog');
    const logOut = () => opened('Claude Code').getByText('Log out');
    const confirm = () => dialog().getByRole('button', {name: 'Log out'});

    it('asks first, then logs out and offers to log in', async () => {
      const {backend} = await openPage();
      await open('Claude Code');

      await logOut().click();

      await expect
        .element(dialog())
        .toMatchTextContent(
          /Log out of Claude Code\?This logs out Claude Code on this whole computer, in your terminals too\./,
        );
      expect(inputsOf(backend, 'codingAgents.logout')).toEqual([]);
      await confirm().click();

      await expect
        .element(opened('Claude Code'))
        .toMatchTextContent(/Not signed in/);
      await expect
        .element(page.getByRole('button', {name: 'Log in', exact: true}))
        .toBeVisible();
      await expect.element(logOut()).not.toBeInTheDocument();
      await expect.element(dialog()).not.toBeInTheDocument();
      expect(inputsOf(backend, 'codingAgents.logout')).toEqual([
        {agent: 'claude-code'},
      ]);
    });

    it('stays logged in when answered so', async () => {
      const {backend} = await openPage();
      await open('Claude Code');

      await logOut().click();
      await dialog().getByRole('button', {name: 'Stay logged in'}).click();

      await expect.element(dialog()).not.toBeInTheDocument();
      await expect
        .element(opened('Claude Code'))
        .toMatchTextContent(/Signed in/);
      expect(inputsOf(backend, 'codingAgents.logout')).toEqual([]);
    });

    it('asks from the row’s menu too', async () => {
      const {backend} = await openPage();

      await row('Antigravity').hover();
      await page.getByRole('button', {name: "Antigravity's actions"}).click();
      await page.getByRole('menuitem', {name: 'Log out…'}).click();
      await confirm().click();

      await expect
        .element(row('Antigravity'))
        .toMatchTextContent(/Not signed in/);
      expect(inputsOf(backend, 'codingAgents.logout')).toEqual([
        {agent: 'antigravity'},
      ]);
    });

    it('says why in the question when it fails, still signed in', async () => {
      const {backend} = await openPage();
      await open('Claude Code');
      await logOut().click();
      // It lost its logout since the page read it.
      backend.codingAgents[0]!.canLogOut = false;

      await confirm().click();

      await expect
        .element(dialog().getByRole('alert'))
        .toHaveTextContent("This agent can't be logged out of from tukod.");
      await expect
        .element(opened('Claude Code'))
        .toMatchTextContent(/Signed in/);
    });

    it('isn’t offered for an agent without a logout, or not signed in', async () => {
      await openPage(b => {
        b.codingAgents[0]!.canLogOut = false;
        b.signOut('antigravity');
      });

      for (const name of ['Claude Code', 'Antigravity']) {
        await row(name).hover();
        await page.getByRole('button', {name: `${name}'s actions`}).click();
        await expect
          .element(page.getByRole('menuitem', {name: 'Check again'}))
          .toBeVisible();
        await expect
          .element(page.getByRole('menuitem', {name: 'Log out…'}))
          .not.toBeInTheDocument();
        await page.getByRole('menuitem', {name: 'Edit defaults'}).click();
        await expect.element(opened(name)).toBeVisible();
        await expect
          .element(opened(name).getByText('Log out', {exact: true}))
          .not.toBeInTheDocument();
      }
    });
  });

  describe('logging in', () => {
    const logIn = () => page.getByRole('button', {name: 'Log in', exact: true});
    const waiting = () =>
      page.getByRole('button', {name: 'Waiting for the browser…'});

    it('logs in its preferred way, waits on the browser, then shows the agent ready', async () => {
      const {backend} = await openPage(b => b.signOut('claude-code'));
      await open('Claude Code');

      await logIn().click();

      await expect.element(waiting()).toBeDisabled();
      await expect
        .element(opened('Claude Code'))
        .toMatchTextContent(/Finish logging in in your browser\.Cancel/);
      expect(inputsOf(backend, 'codingAgents.login')).toEqual([
        {agent: 'claude-code', method: 'claude-ai-login'},
      ]);
      backend.finishLogin('claude-code');

      await expect.element(select('Model')).toBeVisible();
      await expect
        .element(opened('Claude Code'))
        .toMatchTextContent(/Signed in/);
      await expect.element(waiting()).not.toBeInTheDocument();
    });

    it('logs in its other way, as the agent names it', async () => {
      const {backend} = await openPage(b => b.signOut('claude-code'));
      await open('Claude Code');

      await page
        .getByRole('button', {name: 'Use Anthropic Console instead'})
        .click();

      await expect.element(waiting()).toBeVisible();
      expect(inputsOf(backend, 'codingAgents.login')).toEqual([
        {agent: 'claude-code', method: 'console-login'},
      ]);
    });

    it('offers no other way when the agent has one', async () => {
      await openPage(b => b.signOut('antigravity'));
      await open('Antigravity');

      await expect.element(logIn()).toBeVisible();
      await expect
        .element(page.getByRole('button', {name: /instead$/}))
        .not.toBeInTheDocument();
      await expect
        .element(page.getByRole('button', {name: 'Check again'}))
        .toBeVisible();
    });

    it('says what the agent printed when the login fails, and can try again', async () => {
      const {backend} = await openPage(b => b.signOut('claude-code'));
      await open('Claude Code');

      await logIn().click();
      await expect.element(waiting()).toBeVisible();
      backend.failLogin('claude-code', 'Login timed out. Run it again.');

      await expect
        .element(opened('Claude Code').getByRole('alert'))
        .toHaveTextContent('Login timed out. Run it again.');
      await expect.element(logIn()).toBeEnabled();
      await logIn().click();

      await expect
        .element(opened('Claude Code').getByRole('alert'))
        .not.toBeInTheDocument();
      expect(inputsOf(backend, 'codingAgents.login')).toHaveLength(2);
    });

    it('stops waiting when cancelled, and then ignores how that login ends', async () => {
      const {backend} = await openPage(b => b.signOut('claude-code'));
      await open('Claude Code');

      await logIn().click();
      await page.getByRole('button', {name: 'Cancel'}).click();

      await expect.element(logIn()).toBeEnabled();
      await expect
        .element(opened('Claude Code'))
        .not.toMatchTextContent(/Finish logging in in your browser/);
      backend.failLogin('claude-code', 'Login timed out. Run it again.');
      await new Promise(resolve => setTimeout(resolve, 50));
      await expect
        .element(opened('Claude Code').getByRole('alert'))
        .not.toBeInTheDocument();
    });
  });
});
