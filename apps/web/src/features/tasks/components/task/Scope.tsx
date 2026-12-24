import {Link, useNavigate} from '@tanstack/react-router';
import {LeftOut, ScopeItem, SlideIn, SlideList, TaggedText} from '@tukod/ui';
import {useState} from 'react';
import {messageOf, type Task} from '@/lib/api';
import {useUpdateTask} from '../../api/tasks';
import {useReadOnly} from '../../hooks/read-only';
import {EditInPlace} from '../EditInPlace';
import {AddAction, AddActions, NothingYet, PlanSection, Refusal} from './parts';

const PLACE = '/projects/$projectId/tasks/$taskId/scope/$place';

/** Every place the task changes, each with a page of its own, and what it leaves out. */
export function Scope({task}: {task: Task}) {
  const update = useUpdateTask(task);
  const navigate = useNavigate();
  const readOnly = useReadOnly();
  const [refusal, setRefusal] = useState<string | null>(null);
  const {scope, leftOut} = task;
  const params = {projectId: task.projectId, taskId: task.id};

  function remove(number: number): Promise<void> {
    setRefusal(null);
    return update
      .mutateAsync({
        id: task.id,
        scope: scope.filter(place => place.number !== number),
      })
      .catch((error: unknown) => setRefusal(messageOf(error)));
  }

  return (
    <PlanSection title="Scope">
      {scope.length === 0 && (
        <NothingYet>
          Nothing yet. Its agent fills it in before it changes any code.
        </NothingYet>
      )}
      <SlideList>
        {scope.map(place => (
          <SlideIn key={place.number}>
            <ScopeItem
              place={place}
              render={
                <Link to={PLACE} params={{...params, place: place.number}} />
              }
              {...(!readOnly && {onRemove: () => remove(place.number)})}
            />
          </SlideIn>
        ))}
      </SlideList>
      {refusal && <Refusal>{refusal}</Refusal>}
      {(leftOut !== '' || !readOnly) && (
        <LeftOut>
          <EditInPlace
            label="Left out"
            add="Say what it doesn’t do"
            kind="lines"
            value={leftOut}
            placeholder="What it doesn’t do"
            onSave={next => update.mutateAsync({id: task.id, leftOut: next})}
          >
            <p className="text-body whitespace-pre-wrap text-muted select-text">
              <TaggedText text={leftOut} />
            </p>
          </EditInPlace>
        </LeftOut>
      )}
      <AddActions always={scope.length === 0}>
        <AddAction
          onClick={() =>
            navigate({to: PLACE, params: {...params, place: 'new'}})
          }
        >
          Add place
        </AddAction>
      </AddActions>
    </PlanSection>
  );
}
