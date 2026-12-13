export type ToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } };
export type Msg = { role: 'system' | 'user' | 'assistant' | 'tool'; content: string | null; tool_calls?: ToolCall[]; tool_call_id?: string };
export type Tool = { name: string; description: string; parameters: Record<string, unknown>; risky?: boolean; run: (args: any) => Promise<string> };
export type Config = { baseUrl: string; apiKey: string; model: string };
export type Hooks = { confirm?: (name: string, args: unknown) => Promise<boolean>; onTool?: (name: string, args: unknown, result: string) => void };
export type Opts = { fetchFn?: typeof fetch; maxSteps?: number; retryDelayMs?: number };

const MAX_RESULT = 8000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function chat(cfg: Config, messages: Msg[], tools: Tool[], f: typeof fetch, delay: number) {
  const body = JSON.stringify({
    model: cfg.model,
    messages,
    ...(tools.length ? { tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })) } : {}),
  });
  for (let attempt = 0; ; attempt++) {
    const res = await f(cfg.baseUrl.replace(/\/+$/, '') + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
      body,
    });
    if (res.ok) {
      const m = (await res.json())?.choices?.[0]?.message;
      if (!m) throw new Error('رد غير متوقع من النموذج');
      return m as { content: string | null; tool_calls?: ToolCall[] };
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 2) { await sleep(delay * (attempt + 1)); continue; }
    throw new Error(`فشل الطلب (${res.status}): ${(await res.text()).slice(0, 300)}`);
  }
}

// Some models write the call as JSON text instead of using the tool_calls field.
export function parseTextToolCall(content: string, names: string[]): ToolCall | null {
  const m = content.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]);
    const name = o.name ?? o.tool;
    const args = o.arguments ?? o.parameters ?? {};
    if (typeof name !== 'string' || !names.includes(name)) return null;
    return { id: 'text-' + Math.random().toString(36).slice(2), type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } };
  } catch { return null; }
}

async function execute(c: ToolCall, tools: Tool[], hooks: Hooks, seen: Map<string, number>): Promise<string> {
  const tool = tools.find((t) => t.name === c.function.name);
  if (!tool) return `Error: unknown tool "${c.function.name}". Available: ${tools.map((t) => t.name).join(', ')}`;
  let args: unknown;
  try { args = c.function.arguments ? JSON.parse(c.function.arguments) : {}; }
  catch { return 'Error: arguments were not valid JSON. Send the call again with valid JSON.'; }
  const sig = tool.name + c.function.arguments;
  const n = (seen.get(sig) ?? 0) + 1;
  seen.set(sig, n);
  if (n > 2) return 'Error: this exact call was already made twice. Use the earlier results or try something different.';
  if (tool.risky && !(await hooks.confirm?.(tool.name, args))) return 'The user declined this action. Do not retry it; ask what they want instead.';
  try {
    const out = String(await tool.run(args)).slice(0, MAX_RESULT);
    hooks.onTool?.(tool.name, args, out);
    return out;
  } catch (e) { return `Error: ${(e as Error).message}`; }
}

export async function runTurn(cfg: Config, history: Msg[], tools: Tool[], hooks: Hooks = {}, opts: Opts = {}): Promise<Msg[]> {
  const f = opts.fetchFn ?? fetch.bind(globalThis);
  const msgs = [...history];
  const seen = new Map<string, number>();
  for (let step = 0; step < (opts.maxSteps ?? 8); step++) {
    const m = await chat(cfg, msgs, tools, f, opts.retryDelayMs ?? 800);
    let calls: ToolCall[] = m.tool_calls ?? [];
    if (!calls.length && typeof m.content === 'string') {
      const t = parseTextToolCall(m.content, tools.map((x) => x.name));
      if (t) calls = [t];
    }
    if (!calls.length) { msgs.push({ role: 'assistant', content: m.content ?? '' }); return msgs; }
    msgs.push({ role: 'assistant', content: m.content ?? null, tool_calls: calls });
    for (const c of calls) msgs.push({ role: 'tool', tool_call_id: c.id, content: await execute(c, tools, hooks, seen) });
  }
  msgs.push({ role: 'assistant', content: 'توقفت لأن عدد الخطوات وصل إلى الحد الأقصى.' });
  return msgs;
}
