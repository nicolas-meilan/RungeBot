import { describe, expect, it } from 'vitest';
import { parseAiRawResult } from '@runge-bot/core/services/aiService/types';
import { ChannelQueue } from '@runge-bot/core/services/aiService/channelQueue';

describe('parseAiRawResult', () => {
  it('reads answers and commands, normalizing the command name', () => {
    expect(parseAiRawResult('{"answer":"  hola  ","command":null}')).toEqual({ answer: 'hola', command: undefined });
    expect(parseAiRawResult('{"answer":"!comandos","command":null}')).toEqual({ answer: 'comandos', command: undefined });
    expect(parseAiRawResult('{"answer":"","command":{"name":"Rango","value":"  ana "}}')).toEqual({
      answer: '',
      command: { name: '!rango', value: 'ana' },
    });
    expect(parseAiRawResult('{"command":{"name":"!Help","value":""}}')).toEqual({
      answer: undefined,
      command: { name: '!help', value: '' },
    });
  });

  it('follows the decision when the other fields contradict it', () => {
    expect(parseAiRawResult('{"decision":"DECLINE","answer":"x","command":{"name":"!a","value":""}}')).toEqual({ declined: true });
    expect(parseAiRawResult('{"decision":"CONVERSATION","answer":"x","command":{"name":"!a","value":""}}')).toEqual({ answer: 'x', command: undefined });
    expect(parseAiRawResult('{"decision":"COMMAND","answer":"Which one?","command":null}')).toEqual({ answer: 'Which one?', command: undefined });
  });

  it.each([
    'not json',
    '[]',
    'null',
    '"text"',
    '{}',
    '{"answer":"   "}',
    '{"answer":5}',
    '{"answer":"x","command":{"name":"!a"}}',
    '{"answer":"x","command":{"name":1,"value":""}}',
    '{"answer":"x","command":"!a"}',
  ])('rejects %s', (content) => {
    expect(parseAiRawResult(content)).toBeUndefined();
  });
});

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
};

describe('ChannelQueue', () => {
  it('runs the tasks of a channel one after the other, in order', async () => {
    const queue = new ChannelQueue(5);
    const events: string[] = [];
    const first = deferred();
    const a = queue.run('#Canal', async () => { events.push('a:start'); await first.promise; events.push('a:end'); return 'A'; });
    const b = queue.run('#canal', async () => { events.push('b'); return 'B'; });
    await new Promise((resolve) => setImmediate(resolve));
    expect(events).toEqual(['a:start']);
    first.resolve();
    await expect(a).resolves.toEqual({ accepted: true, value: 'A' });
    await expect(b).resolves.toEqual({ accepted: true, value: 'B' });
    expect(events).toEqual(['a:start', 'a:end', 'b']);
  });

  it('runs different channels in parallel', async () => {
    const queue = new ChannelQueue(1);
    const blocker = deferred();
    const slow = queue.run('#uno', () => blocker.promise);
    await expect(queue.run('#dos', async () => 2)).resolves.toEqual({ accepted: true, value: 2 });
    blocker.resolve();
    await slow;
  });

  it('discards tasks when the channel queue is full, and accepts again when it drains', async () => {
    const queue = new ChannelQueue(2);
    const blocker = deferred();
    const first = queue.run('#c', () => blocker.promise);
    const second = queue.run('#c', async () => 'second');
    await expect(queue.run('#C', async () => 'third')).resolves.toEqual({ accepted: false });
    blocker.resolve();
    await first;
    await expect(second).resolves.toEqual({ accepted: true, value: 'second' });
    await expect(queue.run('#c', async () => 'again')).resolves.toEqual({ accepted: true, value: 'again' });
  });

  it('keeps going after a task fails', async () => {
    const queue = new ChannelQueue(3);
    const failing = queue.run('#c', async () => { throw new Error('boom'); });
    const next = queue.run('#c', async () => 'ok');
    await expect(failing).rejects.toThrow('boom');
    await expect(next).resolves.toEqual({ accepted: true, value: 'ok' });
    await expect(queue.run('#c', async () => 'later')).resolves.toEqual({ accepted: true, value: 'later' });
  });
});
