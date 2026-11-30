import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {GoalItem, MilestoneItem, PlanWorkItem} from './PlanItems';

describe('GoalItem and MilestoneItem', () => {
  it('show a goal with its description, edited and removed from its row', async () => {
    const onEdit = vi.fn<() => void>();
    const onRemove = vi.fn<() => void>();
    await render(
      <GoalItem
        number={1}
        text="People sign in with Google"
        description="Through the Google consent screen"
        onEdit={onEdit}
        onRemove={onRemove}
      />,
    );

    await expect
      .element(page.getByText('Through the Google consent screen'))
      .toBeVisible();
    await page.getByText('People sign in with Google').hover();
    await page.getByRole('button', {name: 'Edit G1'}).click();
    await page.getByRole('button', {name: 'Remove G1'}).click();

    expect(onEdit).toHaveBeenCalledOnce();
    expect(onRemove).toHaveBeenCalledOnce();
  });

  it('show a milestone with how many are approved, and its work items', async () => {
    const onOpen = vi.fn<() => void>();
    await render(
      <MilestoneItem
        number={1}
        title="Sign-in works"
        description="The OAuth client, its callback and the users table"
        approved={{count: 1, of: 2}}
      >
        <PlanWorkItem
          number={1}
          title="Auth settings screen"
          session="working"
          column="Review"
          approved
          onOpen={onOpen}
        />
        <PlanWorkItem number={4} title="Callback route" column="Todo" />
      </MilestoneItem>,
    );
    const milestone = page.getByRole('region', {name: 'M1 Sign-in works'});

    await expect.element(milestone.getByText('1 of 2 approved')).toBeVisible();
    await expect.element(milestone.getByText('working')).toBeVisible();
    await expect
      .element(milestone.getByRole('img', {name: 'Approved'}))
      .toBeVisible();
    await milestone.getByRole('button', {name: 'Auth settings screen'}).click();

    expect(onOpen).toHaveBeenCalledOnce();
    expect(
      milestone.getByRole('img', {name: 'Approved'}).elements(),
    ).toHaveLength(1);
  });
});

describe('MilestoneItem’s approvals', () => {
  it('ticks its approved count, and fills the line under its head to match', async () => {
    function Approving() {
      const [count, setCount] = useState(1);
      return (
        <div>
          <button type="button" onClick={() => setCount(3)}>
            Approve
          </button>
          <MilestoneItem
            number={1}
            title="Sign in works"
            approved={{count, of: 4}}
          />
        </div>
      );
    }
    await render(<Approving />);
    const line = () =>
      document.querySelector<HTMLElement>('[data-approved-line]')!.style.scale;

    await expect.element(page.getByText('1 of 4 approved')).toBeVisible();
    expect(line()).toBe('0.25 1');
    await page.getByRole('button', {name: 'Approve'}).click();

    await expect.element(page.getByText('3 of 4 approved')).toBeVisible();
    expect(line()).toBe('0.75 1');
  });
});
