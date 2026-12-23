import {expect, it} from 'vite-plus/test';
import {readToolUpdate} from '../src/index';

it('reads a command as Claude Code sends one: begun as Terminal, then told without its kind', () => {
  const read = (update: object) =>
    readToolUpdate('claude-code', {
      sessionUpdate: 'tool_call_update',
      toolCallId: 't1',
      _meta: {claudeCode: {toolName: 'Bash'}},
      ...update,
    });
  const text = (said: string) => [
    {type: 'content' as const, content: {type: 'text' as const, text: said}},
  ];

  expect([
    read({title: 'Terminal', kind: 'execute', content: [], rawInput: {}}),
    read({
      title: 'npm test',
      content: text('Run the tests'),
      rawInput: {command: 'npm test', description: 'Run the tests'},
    }),
    read({status: 'completed', content: text('```console\n2 passed\n```')}),
  ]).toEqual([
    {command: 'Terminal', output: ''},
    {command: 'npm test', description: 'Run the tests', output: ''},
    {output: '2 passed'},
  ]);
});
