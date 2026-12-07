import { en, type MessageKey } from './en';
import { pl } from './pl';
import { useSettings } from '@/stores/settings';
import { ProviderError } from '@/providers/types';

export type Language = 'pl' | 'en';
const dict: Record<Language, Record<MessageKey, string>> = { en, pl };

export function translate(lang: Language, key: MessageKey, vars?: Record<string, string | number>): string {
  let s = dict[lang]?.[key] ?? en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

export function useT() {
  const lang = useSettings((s) => s.language);
  return (key: MessageKey, vars?: Record<string, string | number>) => translate(lang, key, vars);
}

export function errorKey(err: unknown): MessageKey {
  if (err instanceof ProviderError) return `errors.${err.code}` as MessageKey;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 'errors.network';
  return 'errors.unknown';
}

export type { MessageKey };
