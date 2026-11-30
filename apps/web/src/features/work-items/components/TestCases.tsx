import {cn, Count, EditPanel, Icon, IconButton, TextField} from '@tukod/ui';
import {
  CircleX,
  type LucideIcon,
  Plus,
  Square,
  SquareCheck,
} from 'lucide-react';
import {useState} from 'react';
import {SlideIn, SlideList} from '@/components/motion/SlideIn';
import {messageOf, type TestCase} from '@/lib/api';
import {useAddTestCase, useTestCases} from '../api/work-items';

const MARK: Record<
  TestCase['status'],
  {icon: LucideIcon; tone: string; label: string}
> = {
  passed: {icon: SquareCheck, tone: 'text-done', label: 'Passed'},
  failed: {
    icon: CircleX,
    tone: 'text-failed motion-safe:animate-shake',
    label: 'Failed',
  },
  untested: {icon: Square, tone: 'text-faint', label: 'Not tested yet'},
};

/** The work item's test cases: each one's mark, what it checks and what should happen. */
export function TestCases({taskId, number}: {taskId: string; number: number}) {
  const {data: tests} = useTestCases(taskId, number);
  const add = useAddTestCase(taskId, number);
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const [expected, setExpected] = useState('');
  const [error, setError] = useState<string | null>(null);
  const passed = tests.filter(t => t.status === 'passed').length;

  async function save(): Promise<void> {
    setError(null);
    try {
      await add.mutateAsync({
        taskId,
        number,
        text,
        ...(expected.trim() !== '' && {expected: expected.trim()}),
      });
      setText('');
      setExpected('');
      setAdding(false);
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <section aria-label="Test cases" className="flex flex-col gap-10">
      <div className="flex items-center gap-8">
        <h2 className="text-body font-semibold text-fg-soft">Test cases</h2>
        <span className="text-small text-faint">
          {tests.length === 0 ? (
            'None yet'
          ) : (
            <>
              <Count value={passed} /> of {tests.length} passed
            </>
          )}
        </span>
        <span className="flex-1" />
        <IconButton
          icon={Plus}
          label="Add a test case"
          size={14}
          onClick={() => {
            setError(null);
            setAdding(true);
          }}
        />
      </div>
      <ul className="flex flex-col">
        <SlideList>
          {tests.map(test => {
            const mark = MARK[test.status];
            return (
              <SlideIn
                as="li"
                key={test.id}
                className="flex flex-col gap-4 py-4"
              >
                <div className="flex min-w-0 items-center gap-8">
                  <Icon
                    // A new mark pops in, and a failing one shakes once.
                    key={test.status}
                    icon={mark.icon}
                    label={mark.label}
                    className={cn(
                      'transition-transform duration-80 motion-safe:starting:scale-80',
                      mark.tone,
                    )}
                  />
                  <span className="font-mono text-small text-faint">
                    T{test.number}
                  </span>
                  <span
                    className={cn(
                      'shrink-0 text-body',
                      test.status === 'untested' ? 'text-muted' : 'text-fg',
                    )}
                  >
                    {test.text}
                  </span>
                  {test.expected && (
                    <span className="truncate text-small text-faint">
                      · {test.expected}
                    </span>
                  )}
                </div>
                {test.note && (
                  <p
                    className={cn(
                      'pl-20 font-mono text-small',
                      test.status === 'failed' ? 'text-failed' : 'text-muted',
                    )}
                  >
                    {test.note}
                  </p>
                )}
              </SlideIn>
            );
          })}
        </SlideList>
      </ul>
      {adding && (
        <EditPanel
          label="New test case"
          confirmLabel="Add"
          hint={`Becomes T${Math.max(0, ...tests.map(t => t.number)) + 1}`}
          confirmDisabled={text.trim() === ''}
          onConfirm={save}
          onCancel={() => setAdding(false)}
        >
          <TextField
            label="What it checks"
            value={text}
            onValueChange={setText}
            placeholder="Like “Refreshes an expired token”"
            autoFocus
          />
          <TextField
            label="What should happen"
            value={expected}
            onValueChange={setExpected}
            placeholder="Like “A new access token comes back”"
          />
        </EditPanel>
      )}
      {error && (
        <p role="alert" className="text-small text-failed">
          {error}
        </p>
      )}
    </section>
  );
}
