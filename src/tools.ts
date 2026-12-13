import type { Tool } from './agent';

export interface NoteStore { notes: string[]; save(): Promise<void> }

export function makeTools(store: NoteStore, f: typeof fetch = (...a) => fetch(...a)): Tool[] {
  return [
    {
      name: 'remember',
      description: 'Save a short note about the user (a preference, a fact, a person) so it is available in future chats.',
      parameters: { type: 'object', properties: { note: { type: 'string' } }, required: ['note'] },
      run: async ({ note }) => { store.notes.push(String(note).slice(0, 500)); await store.save(); return 'Saved.'; },
    },
    {
      name: 'list_notes',
      description: 'List the saved notes.',
      parameters: { type: 'object', properties: {} },
      run: async () => (store.notes.length ? store.notes.map((n, i) => `${i + 1}. ${n}`).join('\n') : 'No notes yet.'),
    },
    {
      name: 'forget_all_notes',
      description: 'Delete every saved note. Asks the user first.',
      parameters: { type: 'object', properties: {} },
      risky: true,
      run: async () => { store.notes.length = 0; await store.save(); return 'All notes deleted.'; },
    },
    {
      name: 'fetch_url',
      description: 'Download a web page (https only) and return its text.',
      parameters: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] },
      run: async ({ url }) => {
        if (!/^https:\/\//i.test(String(url))) throw new Error('Only https:// links are allowed.');
        const res = await f(String(url));
        if (!res.ok) throw new Error(`Page returned ${res.status}.`);
        const html = await res.text();
        return html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 6000);
      },
    },
  ];
}
