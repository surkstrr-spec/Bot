import { Preferences } from '@capacitor/preferences';
import type { Msg } from './agent';

export type Settings = { baseUrl: string; apiKey: string; model: string; botName: string; instructions: string };
export const defaults: Settings = {
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  apiKey: '',
  model: 'gemini-2.5-flash',
  botName: 'مساعدي',
  instructions: 'أنت مساعد ودود وموجز. أجب بلغة المستخدم. استخدم الأدوات عندما تفيد، وسجّل بـ remember ما يطلب المستخدم تذكّره.',
};

async function get<T>(key: string, d: T): Promise<T> {
  const { value } = await Preferences.get({ key });
  if (!value) return d;
  try { return JSON.parse(value) as T; } catch { return d; }
}
const put = (key: string, v: unknown) => Preferences.set({ key, value: JSON.stringify(v) });

export const loadSettings = async () => ({ ...defaults, ...(await get<Partial<Settings>>('settings', {})) });
export const saveSettings = (s: Settings) => put('settings', s);
export const loadNotes = () => get<string[]>('notes', []);
export const saveNotes = (n: string[]) => put('notes', n);
export const loadChat = () => get<Msg[]>('chat', []);
export function saveChat(m: Msg[]) {
  let t = m.slice(-60);
  while (t.length && t[0].role !== 'user') t = t.slice(1); // never start inside a tool sequence
  return put('chat', t);
}
