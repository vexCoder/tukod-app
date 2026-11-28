import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import type {Database, ToolCallState} from '../../src/index';

const t = (minute: number) => new Date(Date.UTC(2026, 10, 28, 10, minute));

function editCall(
  turnId: string,
  overrides: Partial<ToolCallState> = {},
): ToolCallState {
  return {
    turnId,
    callId: 'toolu_1',
    name: 'Write',
    kind: 'edit',
    title: 'Write hello.txt',
    status: 'pending',
    command: null,
    input: {file_path: '/work/hello.txt', content: 'hi'},
    output: '',
    permission: null,
    startedAt: t(1),
    finishedAt: null,
    changes: [{path: '/work/hello.txt', oldText: null, newText: 'hi'}],
    ...overrides,
  };
}

/**
 * What every database adapter must do. Each adapter runs this same suite, so
 * they all behave the same from core's side.
 */
export function describeDatabaseContract(
  name: string,
  open: () => Promise<Database>,
): void {
  describe(`${name} database`, () => {
    let db: Database;
    beforeEach(async () => {
      db = await open();
    });
    afterEach(async () => {
      await db.close();
    });

    const newSession = (id = 'session-1', startedAt = t(0)) =>
      db.sessions.create({id, agent: 'claude-code', cwd: '/work', startedAt});

    describe('sessions', () => {
      it('creates a session and reads it back', async () => {
        await db.sessions.create({
          id: 'session-1',
          agent: 'claude-code',
          cwd: '/work',
          model: 'opus',
          startedAt: t(0),
        });

        expect(await db.sessions.get('session-1')).toEqual({
          id: 'session-1',
          agent: 'claude-code',
          cwd: '/work',
          model: 'opus',
          effort: null,
          startedAt: t(0),
          closedAt: null,
        });
        expect(await db.sessions.get('nope')).toBeNull();
      });

      it('lists sessions newest first', async () => {
        await newSession('older', t(0));
        await newSession('newer', t(5));

        expect((await db.sessions.list()).map(s => s.id)).toEqual([
          'newer',
          'older',
        ]);
      });

      it('closes a session', async () => {
        await newSession();
        await db.sessions.close('session-1', t(9));

        expect((await db.sessions.get('session-1'))?.closedAt).toEqual(t(9));
      });
    });

    describe('turns', () => {
      it('starts and ends a turn with its usage', async () => {
        await newSession();
        const id = await db.turns.start({
          sessionId: 'session-1',
          prompt: 'Create hello.txt',
          startedAt: t(1),
        });
        await db.turns.end(id, {
          stopReason: 'end_turn',
          endedAt: t(2),
          usage: {
            contextUsed: 41000,
            contextSize: 1000000,
            cost: {amount: 0.21, currency: 'USD'},
          },
        });

        expect(await db.turns.listBySession('session-1')).toEqual([
          {
            id,
            sessionId: 'session-1',
            prompt: 'Create hello.txt',
            stopReason: 'end_turn',
            startedAt: t(1),
            endedAt: t(2),
            usage: {
              contextUsed: 41000,
              contextSize: 1000000,
              cost: {amount: 0.21, currency: 'USD'},
            },
          },
        ]);
      });

      it('lists turns oldest first, unfinished ones without usage', async () => {
        await newSession();
        const first = await db.turns.start({
          sessionId: 'session-1',
          prompt: 'one',
          startedAt: t(1),
        });
        const second = await db.turns.start({
          sessionId: 'session-1',
          prompt: 'two',
          startedAt: t(2),
        });

        const turns = await db.turns.listBySession('session-1');
        expect(turns.map(turn => turn.id)).toEqual([first, second]);
        expect(turns[1]).toMatchObject({
          stopReason: null,
          endedAt: null,
          usage: null,
        });
      });

      it('refuses a turn for a session that does not exist', async () => {
        await expect(
          db.turns.start({sessionId: 'nope', prompt: 'x', startedAt: t(1)}),
        ).rejects.toBeInstanceOf(Error);
      });
    });

    describe('events', () => {
      it("numbers each session's events 1, 2, 3 and reads them back in order", async () => {
        await newSession('a');
        await newSession('b');
        const turnId = await db.turns.start({
          sessionId: 'a',
          prompt: 'x',
          startedAt: t(1),
        });

        await db.events.append({
          sessionId: 'a',
          turnId: null,
          at: t(0),
          type: 'setting',
          data: {id: 'mode', value: 'default'},
        });
        await db.events.append({
          sessionId: 'b',
          turnId: null,
          at: t(0),
          type: 'setting',
          data: {id: 'mode', value: 'default'},
        });
        const message = await db.events.append({
          sessionId: 'a',
          turnId,
          at: t(1),
          type: 'message',
          data: {text: 'hi', nested: {list: [1, 2, {deep: true}]}},
        });

        expect(message).toEqual({
          id: expect.any(String),
          sessionId: 'a',
          turnId,
          seq: 2,
          at: t(1),
          type: 'message',
          data: {text: 'hi', nested: {list: [1, 2, {deep: true}]}},
        });
        expect(
          (await db.events.listBySession('a')).map(e => [e.seq, e.type]),
        ).toEqual([
          [1, 'setting'],
          [2, 'message'],
        ]);
        expect((await db.events.listBySession('b')).map(e => e.seq)).toEqual([
          1,
        ]);
      });

      it('never gives two events the same number, even when appended at once', async () => {
        await newSession();

        await Promise.all(
          Array.from({length: 20}, (_, i) =>
            db.events.append({
              sessionId: 'session-1',
              turnId: null,
              at: t(0),
              type: 'message',
              data: {i},
            }),
          ),
        );

        expect(
          (await db.events.listBySession('session-1')).map(e => e.seq),
        ).toEqual(Array.from({length: 20}, (_, i) => i + 1));
      });
    });

    describe('tool calls', () => {
      it('saves a call with its file changes', async () => {
        await newSession();
        const turnId = await db.turns.start({
          sessionId: 'session-1',
          prompt: 'x',
          startedAt: t(1),
        });

        const id = await db.toolCalls.save(editCall(turnId));

        expect(await db.toolCalls.listByTurn(turnId)).toEqual([
          {id, ...editCall(turnId)},
        ]);
      });

      it('updates the same call in place and replaces its changes', async () => {
        await newSession();
        const turnId = await db.turns.start({
          sessionId: 'session-1',
          prompt: 'x',
          startedAt: t(1),
        });
        const id = await db.toolCalls.save(editCall(turnId));

        const updated = editCall(turnId, {
          status: 'completed',
          permission: 'allow',
          finishedAt: t(2),
          changes: [
            {path: '/work/hello.txt', oldText: null, newText: 'hi there'},
          ],
        });
        const sameId = await db.toolCalls.save(updated);

        expect(sameId).toBe(id);
        expect(await db.toolCalls.listByTurn(turnId)).toEqual([
          {id, ...updated},
        ]);
      });

      it('saves nothing when part of a save fails', async () => {
        await newSession();
        const turnId = await db.turns.start({
          sessionId: 'session-1',
          prompt: 'x',
          startedAt: t(1),
        });
        // The call itself is fine; its file change is not.
        const broken = editCall(turnId, {
          changes: [
            {
              path: '/work/hello.txt',
              oldText: null,
              newText: null as unknown as string,
            },
          ],
        });

        await expect(db.toolCalls.save(broken)).rejects.toBeInstanceOf(Error);
        expect(await db.toolCalls.listByTurn(turnId)).toEqual([]);
      });

      it('lists calls in the order they started', async () => {
        await newSession();
        const turnId = await db.turns.start({
          sessionId: 'session-1',
          prompt: 'x',
          startedAt: t(1),
        });
        await db.toolCalls.save(
          editCall(turnId, {callId: 'late', startedAt: t(3)}),
        );
        await db.toolCalls.save(
          editCall(turnId, {callId: 'early', startedAt: t(2)}),
        );

        expect(
          (await db.toolCalls.listByTurn(turnId)).map(c => c.callId),
        ).toEqual(['early', 'late']);
      });

      it('finds every call that changed a file, across turns', async () => {
        await newSession();
        const first = await db.turns.start({
          sessionId: 'session-1',
          prompt: 'one',
          startedAt: t(1),
        });
        const second = await db.turns.start({
          sessionId: 'session-1',
          prompt: 'two',
          startedAt: t(5),
        });
        await db.toolCalls.save(editCall(first, {startedAt: t(2)}));
        await db.toolCalls.save(
          editCall(second, {
            callId: 'toolu_2',
            startedAt: t(6),
            changes: [{path: '/work/other.txt', oldText: null, newText: 'x'}],
          }),
        );
        await db.toolCalls.save(
          editCall(second, {callId: 'toolu_3', startedAt: t(7)}),
        );

        expect(
          (await db.toolCalls.listByFile('/work/hello.txt')).map(c => [
            c.turnId,
            c.callId,
          ]),
        ).toEqual([
          [first, 'toolu_1'],
          [second, 'toolu_3'],
        ]);
      });
    });
  });
}
