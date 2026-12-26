import { DestroyRef, inject, signal } from '@angular/core';

const searchDelayMs = 500;

export function createSearchInput(apply: (query: string) => void, initial = '') {
  const value = signal(initial);
  let applied = initial;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function cancel(): void {
    clearTimeout(timer);
    timer = undefined;
  }

  function update(query: string, event?: Event): void {
    if ((event instanceof InputEvent || event instanceof KeyboardEvent) && event.isComposing) return;
    if (timer !== undefined && query === value()) return;

    cancel();
    value.set(query);
    if (query === applied) return;

    timer = setTimeout(() => {
      timer = undefined;
      applied = query;
      apply(query);
    }, searchDelayMs);
  }

  function reset(): void {
    cancel();
    applied = '';
    value.set('');
  }

  inject(DestroyRef).onDestroy(cancel);
  return { value: value.asReadonly(), update, cancel, reset };
}
