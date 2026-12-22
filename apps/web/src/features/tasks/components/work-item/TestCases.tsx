import {
  Count,
  EditPanel,
  IconButton,
  SlideIn,
  SlideList,
  TestCaseRow,
  TextField,
} from '@tukod/ui';
import {Plus} from 'lucide-react';
import {useState} from 'react';
import {messageOf, type Task} from '@/lib/api';
import {useAddTestCase, useTestCases} from '../../api/plan';
import {useReadOnly} from '../../hooks/read-only';

/** The work item's test cases: each one's mark, what it checks and what should happen. */
export function TestCases({
  task,
  number,
}: {
  task: Pick<Task, 'id' | 'projectId'>;
  number: number;
}) {
  const taskId = task.id;
  const {data: tests} = useTestCases(taskId, number);
  const add = useAddTestCase(task, number);
  const readOnly = useReadOnly();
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
        {!readOnly && (
          <IconButton
            icon={Plus}
            label="Add a test case"
            size={14}
            onClick={() => {
              setError(null);
              setAdding(true);
            }}
          />
        )}
      </div>
      <ul className="flex flex-col">
        <SlideList>
          {tests.map(test => (
            <SlideIn as="li" key={test.id}>
              <TestCaseRow
                number={test.number}
                text={test.text}
                expected={test.expected}
                note={test.note}
                status={test.status}
              />
            </SlideIn>
          ))}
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
