import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { components } from './identity.generated';
import { Preferences } from './preferences';

export type Profile = components['schemas']['Profile'];
export type ProfilePatch = components['schemas']['ProfilePatch'];
export type IdentityError = components['schemas']['Error'];

const timeout = { timeout: 12000 } as const;

export function safeProtectedRoute(value: string | null): string {
  const scopedMovements = /^\/inventory\/movements\?(?:batch_id|product_id|movement_id|reference)=[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  return value && value.trim() === value && (['/account#profile', '/account#security', '/settings/fields', '/suppliers',
    '/products', '/products/setup', '/products/new', '/inventory', '/inventory/movements',
    '/inventory/locations', '/inventory/receive', '/inventory/receipts', '/sales'].includes(value) ||
    /^\/products\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/edit$/i.test(value) ||
    /^\/inventory\/(receipts|receive)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ||
    /^\/sales\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ||
    scopedMovements.test(value))
    ? value : '/account';
}

export function identityError(error: unknown): IdentityError {
  if (error instanceof HttpErrorResponse && error.error &&
      typeof error.error.code === 'string' && typeof error.error.request_id === 'string') {
    return error.error as IdentityError;
  }
  return { code: 'unavailable', request_id: '' };
}

@Injectable({ providedIn: 'root' })
export class Session {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly preferences = inject(Preferences);
  private readonly active = signal<Profile | null>(null);
  private readonly nextNotice = signal<IdentityError | null>(null);
  private readonly channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('superpos.session');
  private expiryTimer: ReturnType<typeof setTimeout> | undefined;
  private checked: Promise<boolean> | undefined;
  private revision = 0;
  readonly profile = this.active.asReadonly();
  readonly notice = this.nextNotice.asReadonly();

  constructor() {
    this.channel?.addEventListener('message', (event: MessageEvent<unknown>) => {
      if (event.data === 'signed-out' && this.profile()) this.end(false);
    });
  }

  private accept(profile: Profile, applyLanguage: boolean): void {
    this.revision++;
    this.active.set(profile);
    this.nextNotice.set(null);
    if (applyLanguage) this.preferences.setLanguage(profile.preferred_language);
    clearTimeout(this.expiryTimer);
    const delay = Math.max(0, Date.parse(profile.session_expires_at) - Date.now());
    this.expiryTimer = setTimeout(() => {
      this.end(true, { code: 'authentication_required', request_id: '' });
    }, delay);
  }

  private clear(notice: IdentityError | null): void {
    this.revision++;
    this.active.set(null);
    this.nextNotice.set(notice);
    clearTimeout(this.expiryTimer);
  }

  private end(expired: boolean, notice: IdentityError | null = null): void {
    const returnTo = safeProtectedRoute(this.router.url);
    this.clear(notice);
    const destination = this.router.createUrlTree(['/login'], {
      queryParams: expired ? { returnTo } : undefined,
    });
    void this.router.navigateByUrl(destination, { replaceUrl: true });
  }

  check(): Promise<boolean> {
    if (this.checked) return this.checked;
    const revision = this.revision;
    this.checked = firstValueFrom(this.http.get<Profile>('/api/v1/me', timeout))
      .then(profile => {
        if (revision === this.revision) this.accept(profile, !this.active());
        return !!this.active();
      })
      .catch((error: unknown) => {
        if (revision === this.revision) {
          const details = identityError(error);
          this.clear(this.active() || details.code !== 'authentication_required' ? details : null);
        }
        return !!this.active();
      })
      .finally(() => { this.checked = undefined; });
    return this.checked;
  }

  async verifyVisible(): Promise<void> {
    if (this.active() && !await this.check()) this.end(true, this.notice());
  }

  async signIn(username: string, password: string, returnTo: string | null): Promise<void> {
    const profile = await firstValueFrom(this.http.post<Profile>('/api/v1/sessions', { username, password }, timeout));
    this.accept(profile, true);
    await this.router.navigateByUrl(safeProtectedRoute(returnTo), { replaceUrl: true });
  }

  async signOut(): Promise<void> {
    try {
      await firstValueFrom(this.http.delete('/api/v1/sessions/current', timeout));
    } catch (error: unknown) {
      if (identityError(error).code !== 'authentication_required') throw error;
    }
    this.channel?.postMessage('signed-out');
    this.end(false);
  }

  async update(patch: ProfilePatch): Promise<Profile> {
    const revision = this.revision;
    try {
      const profile = await firstValueFrom(this.http.patch<Profile>('/api/v1/me', patch, timeout));
      // A background confirmation may refresh profile data while a form saves.
      if (this.active()?.admin_id === profile.admin_id) {
        this.accept(profile, false);
      }
      return profile;
    } catch (error: unknown) {
      if (this.active() && identityError(error).code === 'authentication_required' &&
          (revision === this.revision || !await this.check())) {
        this.end(true, identityError(error));
      }
      throw error;
    }
  }
}

export const requireSession: CanActivateFn = async (_route, state) => {
  const session = inject(Session);
  const router = inject(Router);
  return await session.check() || router.createUrlTree(['/login'], {
    queryParams: { returnTo: safeProtectedRoute(state.url) },
  });
};

export const requireAnonymous: CanActivateFn = async route => {
  const session = inject(Session);
  const router = inject(Router);
  if (session.notice()) return true;
  return await session.check() ? router.parseUrl(safeProtectedRoute(route.queryParamMap.get('returnTo'))) : true;
};
