import { runTurn, type Msg } from './agent';
import { makeTools } from './tools';
import * as S from './store';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const PRESETS: Record<string, { baseUrl: string; model: string }> = {
  gemini: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash' },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', model: '' },
};
const store = { notes: [] as string[], save: () => S.saveNotes(store.notes).then(() => undefined) };
const tools = makeTools(store);
let settings: S.Settings;
let chat: Msg[] = [];
let busy = false;

function bubble(text: string, cls: string) {
  const d = document.createElement('div');
  d.className = cls; d.textContent = text; d.dir = 'auto';
  $('log').append(d); $('log').scrollTop = $('log').scrollHeight;
}
function render() {
  $('log').innerHTML = '';
  $('title').textContent = settings.botName;
  const shown = chat.filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content);
  if (!shown.length) {
    const e = document.createElement('div'); e.className = 'empty';
    e.textContent = settings.apiKey ? `ابدأ بكتابة رسالة إلى ${settings.botName}.` : 'للبدء: افتح «الإعدادات» والصق مفتاح API الخاص بك.';
    $('log').append(e); return;
  }
  for (const m of shown) bubble(m.content!, m.role === 'user' ? 'm u' : 'm a');
}
function ask(text: string) {
  return new Promise<boolean>((resolve) => {
    const d = $<HTMLDialogElement>('confirm'); $('confirm-text').textContent = text;
    const done = (v: boolean) => { d.close(); resolve(v); };
    $('yes').onclick = () => done(true); $('no').onclick = () => done(false); d.oncancel = () => resolve(false);
    d.showModal();
  });
}
function systemPrompt() {
  const n = store.notes.length ? '\n\nملاحظات محفوظة عن المستخدم:\n' + store.notes.map((x) => '- ' + x).join('\n') : '';
  return { role: 'system', content: settings.instructions + n } as Msg;
}
async function send(text: string) {
  if (busy || !text.trim()) return;
  if (!settings.apiKey) { $<HTMLDialogElement>('settings').showModal(); return; }
  busy = true; $<HTMLButtonElement>('send').disabled = true;
  chat.push({ role: 'user', content: text }); render();
  try {
    const out = await runTurn(settings, [systemPrompt(), ...chat], tools, {
      confirm: (name) => ask(`يريد البوت تنفيذ الإجراء «${name}». هل توافق؟`),
      onTool: (name) => bubble(`استخدم الأداة: ${name}`, 't'),
    });
    chat = out.slice(1); // drop system prompt; it is rebuilt each turn
    await S.saveChat(chat); render();
  } catch (e) { bubble((e as Error).message, 'm err'); }
  busy = false; $<HTMLButtonElement>('send').disabled = false;
}
function fillSettings() {
  for (const k of ['baseUrl', 'apiKey', 'model', 'botName', 'instructions'] as const) $<HTMLInputElement>(k).value = settings[k];
}
$('form').addEventListener('submit', (e) => { e.preventDefault(); const i = $<HTMLTextAreaElement>('input'); const t = i.value; i.value = ''; void send(t); });
$('open-settings').onclick = () => { fillSettings(); $<HTMLDialogElement>('settings').showModal(); };
$('preset').onchange = (e) => {
  const p = PRESETS[(e.target as HTMLSelectElement).value]; if (!p) return;
  $<HTMLInputElement>('baseUrl').value = p.baseUrl; $<HTMLInputElement>('model').value = p.model;
};
$('settings-form').addEventListener('submit', async (e) => {
  if ((e.submitter as HTMLButtonElement | null)?.value !== 'save') return;
  for (const k of ['baseUrl', 'apiKey', 'model', 'botName', 'instructions'] as const) settings[k] = $<HTMLInputElement>(k).value.trim();
  await S.saveSettings(settings); render();
});
$('clear').onclick = async () => { chat = []; await S.saveChat(chat); render(); $<HTMLDialogElement>('settings').close(); };

(async () => {
  settings = await S.loadSettings(); store.notes = await S.loadNotes(); chat = await S.loadChat(); render();
})();
