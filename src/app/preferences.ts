import { DOCUMENT } from '@angular/common';
import { computed, inject, Injectable, signal } from '@angular/core';
import messages from './messages.json';
import administrationMessages from './administration-messages.json';
import catalogueMessages from './catalogue-messages.json';
import receivingMessages from './receiving-messages.json';
import stockControlsMessages from './stock-controls-messages.json';
import salesMessages from './sales-messages.json';
import type { components } from './identity.generated';

export type Language = components['schemas']['Profile']['preferred_language'];
type Theme = 'graphite' | 'pearl' | 'system';

export const languages: readonly { value: Language; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'si', label: 'සිංහල' },
  { value: 'ta', label: 'தமிழ்' },
];

function stored(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function persist(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* Storage can be disabled. */ }
}

function isLanguage(value: string | null): value is Language {
  return value === 'en' || value === 'si' || value === 'ta';
}

function isTheme(value: string | null): value is Theme {
  return value === 'graphite' || value === 'pearl' || value === 'system';
}

@Injectable({ providedIn: 'root' })
export class Preferences {
  private readonly document = inject(DOCUMENT);
  private readonly selectedLanguage = signal<Language>('en');
  private readonly selectedTheme = signal<Theme>('system');
  private readonly configuration = signal<{ options: Language[]; fallback: Language } | null>(null);
  readonly language = computed(() => {
    const policy = this.configuration();
    const selected = this.selectedLanguage();
    return policy && !policy.options.includes(selected) ? policy.fallback : selected;
  });
  readonly theme = this.selectedTheme.asReadonly();
  private readonly tradeDateTime = computed(() => new Intl.DateTimeFormat(
    { en: 'en-LK', si: 'si-LK', ta: 'ta-LK' }[this.language()],
    { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Colombo' },
  ));
  readonly availableLanguages = computed(() => {
    const policy = this.configuration();
    return languages.filter(language => !policy || policy.options.includes(language.value));
  });
  readonly labels = computed(() => ({
    ...messages[this.language()], ...administrationMessages[this.language()], ...catalogueMessages[this.language()],
    ...receivingMessages[this.language()], ...stockControlsMessages[this.language()],
    ...salesMessages[this.language()],
  }));

  constructor() {
    const language = stored('superpos.language');
    const theme = stored('superpos.theme');
    this.setLanguage(isLanguage(language) ? language : 'en');
    this.setTheme(isTheme(theme) ? theme : 'system');
  }

  setLanguage(value: string): void {
    if (!isLanguage(value)) return;
    this.selectedLanguage.set(value);
    this.document.documentElement.lang = this.language();
    persist('superpos.language', value);
  }

  configureLanguages(policy: { options: Language[]; fallback: Language } | null): void {
    this.configuration.set(policy);
    this.document.documentElement.lang = this.language();
  }

  setTheme(value: string): void {
    if (!isTheme(value)) return;
    this.selectedTheme.set(value);
    this.document.documentElement.dataset['theme'] = value;
    persist('superpos.theme', value);
  }

  formatTradeInstant(value: string): string {
    return this.tradeDateTime().format(new Date(value));
  }
}
