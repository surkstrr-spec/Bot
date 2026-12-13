import { describe, expect, it } from 'vitest';
import { runTurn, type Msg, type Tool } from './agent';

const cfg = { baseUrl: 'https://x.test/v1', apiKey: 'k', model: 'm' };
const user: Msg[] = [{ role: 'user', content: 'hi' }];
const reply = (message: object, status = 200) => new Response(JSON.stringify({ choices: [{ message }] }), { status });
const call = (name: string, args: string, id = 'c1') => ({ content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: args } }] });
function mock(...responses: (() => Response)[]) {
  const bodies: any[] = []; let i = 0;
  const fetchFn = (async (_u: string, init: any) => { bodies.push(JSON.parse(init.body)); return responses[Math.min(i++, responses.length - 1)](); }) as unknown as typeof fetch;
  return { fetchFn, bodies };
}
const echo: Tool = { name: 'echo', description: 'd', parameters: { type: 'object', properties: {} }, run: async (a) => 'got ' + a.text };
const danger: Tool = { ...echo, name: 'danger', risky: true, run: async () => 'done' };

describe('runTurn', () => {
  it('runs a tool and sends its result back to the model', async () => {
    const m = mock(() => reply(call('echo', '{"text":"yo"}')), () => reply({ content: 'final' }));
    const out = await runTurn(cfg, user, [echo], {}, { fetchFn: m.fetchFn });
    expect(out.at(-1)?.content).toBe('final');
    expect(m.bodies[1].messages.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'c1', content: 'got yo' });
    expect(m.bodies[0].tools[0].function.name).toBe('echo');
  });
  it('does not run a risky tool the user declines', async () => {
    const m = mock(() => reply(call('danger', '{}')), () => reply({ content: 'ok' }));
    const out = await runTurn(cfg, user, [danger], { confirm: async () => false }, { fetchFn: m.fetchFn });
    expect(out.find((x) => x.role === 'tool')?.content).toMatch(/declined/);
  });
  it('declines risky tools when no confirm hook exists', async () => {
    const m = mock(() => reply(call('danger', '{}')), () => reply({ content: 'ok' }));
    const out = await runTurn(cfg, user, [danger], {}, { fetchFn: m.fetchFn });
    expect(out.find((x) => x.role === 'tool')?.content).toMatch(/declined/);
  });
  it('runs a risky tool after approval', async () => {
    const m = mock(() => reply(call('danger', '{}')), () => reply({ content: 'ok' }));
    const out = await runTurn(cfg, user, [danger], { confirm: async () => true }, { fetchFn: m.fetchFn });
    expect(out.find((x) => x.role === 'tool')?.content).toBe('done');
  });
  it('blocks a third identical call', async () => {
    const m = mock(() => reply(call('echo', '{"text":"a"}')));
    const out = await runTurn(cfg, user, [echo], {}, { fetchFn: m.fetchFn, maxSteps: 4 });
    const results = out.filter((x) => x.role === 'tool').map((x) => x.content);
    expect(results[2]).toMatch(/already made twice/);
  });
  it('reports invalid JSON arguments to the model instead of crashing', async () => {
    const m = mock(() => reply(call('echo', '{bad')), () => reply({ content: 'fixed' }));
    const out = await runTurn(cfg, user, [echo], {}, { fetchFn: m.fetchFn });
    expect(out.find((x) => x.role === 'tool')?.content).toMatch(/not valid JSON/);
  });
  it('understands a tool call written as text', async () => {
    const m = mock(() => reply({ content: '```json\n{"name":"echo","arguments":{"text":"t"}}\n```' }), () => reply({ content: 'end' }));
    const out = await runTurn(cfg, user, [echo], {}, { fetchFn: m.fetchFn });
    expect(out.find((x) => x.role === 'tool')?.content).toBe('got t');
  });
  it('retries on 429 and then succeeds', async () => {
    const m = mock(() => new Response('slow down', { status: 429 }), () => reply({ content: 'hi' }));
    const out = await runTurn(cfg, user, [], {}, { fetchFn: m.fetchFn, retryDelayMs: 1 });
    expect(out.at(-1)?.content).toBe('hi');
    expect(m.bodies).toHaveLength(2);
  });
  it('throws a readable error on 401', async () => {
    const m = mock(() => new Response('bad key', { status: 401 }));
    await expect(runTurn(cfg, user, [], {}, { fetchFn: m.fetchFn })).rejects.toThrow(/401/);
  });
});
