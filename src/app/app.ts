import { DOCUMENT } from '@angular/common';
import { afterRenderEffect, Component, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { Configuration } from './administration';
import { IdentityFeedback } from './identity-feedback';
import { LoadingSkeleton } from './loading-skeleton';
import { Preferences } from './preferences';
import { identityError, IdentityError, Session } from './session';

@Component({
  selector: 'superpos-root',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, IdentityFeedback, LoadingSkeleton],
  host: {
    '(window:pagehide)': 'hideBeforeCache()',
    '(window:pageshow)': 'restoreFromCache($event)',
    '(document:visibilitychange)': 'verifyOnReturn()',
  },
  template: `
    <a class="skip" href="#main-content">{{ labels().skip }}</a>
    <div class="frame" [class.authenticated]="!!session.profile()">
      @if (session.profile()) {
        <aside class="sidebar">
          <div class="brand-plaque"><span class="brand-mark" aria-hidden="true">H</span>{{ labels().brand }}</div>
          <nav [attr.aria-label]="labels().navigation">
            <a class="nav-key" routerLink="/account" routerLinkActive="active" ariaCurrentWhenActive="page">
              {{ labels().account }}
            </a>
            <a class="nav-key" routerLink="/suppliers" routerLinkActive="active" ariaCurrentWhenActive="page">
              {{ labels().suppliers }}
            </a>
            <a class="nav-key" routerLink="/products" routerLinkActive="active"
              [attr.aria-current]="pageTitle() === 'products' ? 'page' : null">
              {{ labels().products }}
            </a>
            <a class="nav-key" routerLink="/inventory" [class.active]="pageTitle() === 'inventoryOverview'"
              [attr.aria-current]="pageTitle() === 'inventoryOverview' ? 'page' : null">{{ labels().inventoryOverview }}</a>
            <a class="nav-key" routerLink="/inventory/movements" routerLinkActive="active"
              ariaCurrentWhenActive="page">{{ labels().stockMovements }}</a>
            @if (configuration.show('storage_location')) {
              <a class="nav-key" routerLink="/inventory/locations" routerLinkActive="active" ariaCurrentWhenActive="page">
                {{ labels().stockLocations }}
              </a>
            }
            <a class="nav-key" routerLink="/inventory/receive" routerLinkActive="active"
              [attr.aria-current]="pageTitle() === 'receiveStock' ? 'page' : null">
              {{ labels().receiveStock }}
            </a>
            <a class="nav-key" routerLink="/inventory/receipts" routerLinkActive="active"
              [attr.aria-current]="pageTitle() === 'receiptHistory' ? 'page' : null">
              {{ labels().receiptHistory }}
            </a>
            <a class="nav-key" routerLink="/sales" routerLinkActive="active"
              [attr.aria-current]="pageTitle() === 'salesHistory' ? 'page' : null">{{ labels().salesHistory }}</a>
            <a class="nav-key" routerLink="/settings/fields" routerLinkActive="active" ariaCurrentWhenActive="page">
              {{ labels().fieldSettings }}
            </a>
          </nav>
          <div class="sidebar-footer">
            <button class="nav-key" type="button" aria-haspopup="dialog" (click)="confirmSignOut(signOutDialog)">
              {{ labels().signOut }}
            </button>
          </div>
        </aside>
        <dialog #signOutDialog class="panel sign-out-dialog" aria-labelledby="sign-out-title"
          aria-describedby="sign-out-hint" [attr.aria-busy]="signingOut()"
          (cancel)="handleSignOutCancel($event)">
          <h2 id="sign-out-title">{{ labels().signOutTitle }}</h2>
          <p id="sign-out-hint">{{ labels().signOutHint }}</p>
          <superpos-identity-feedback [error]="signOutError()"/>
          <div class="actions">
            <button class="secondary" type="button" autofocus (click)="signOutDialog.close()" [disabled]="signingOut()">
              {{ labels().cancel }}
            </button>
            <button class="primary" type="button" (click)="signOut(signOutDialog)" [disabled]="signingOut()">
              {{ signingOut() ? labels().working : labels().signOut }}
            </button>
          </div>
        </dialog>
      }
      <div class="workspace">
        <header class="top-bar panel">
          @if (session.profile()) {
            <h1>{{ labels()[pageTitle()] }}</h1>
          } @else {
            <div class="brand"><span class="brand-mark" aria-hidden="true">H</span>{{ labels().brand }}</div>
          }
          <div class="tools">
            <label>
              <span>{{ labels().displayLanguage }}</span>
              <select #languageSelect (change)="prefs.setLanguage(languageSelect.value)">
                @for (language of prefs.availableLanguages(); track language.value) {
                  <option [value]="language.value" [lang]="language.value" [selected]="prefs.language() === language.value">{{ language.label }}</option>
                }
              </select>
            </label>
            <label>
              <span>{{ labels().theme }}</span>
              <select #themeSelect [value]="prefs.theme()" (change)="prefs.setTheme(themeSelect.value)">
                <option value="system">{{ labels().system }}</option>
                <option value="graphite">{{ labels().graphite }}</option>
                <option value="pearl">{{ labels().pearl }}</option>
              </select>
            </label>
          </div>
        </header>
        <main id="main-content" tabindex="-1">
          @if (!routeReady()) {
            <div class="panel" [class.login-panel]="!session.profile()" [class.admin-panel]="!!session.profile()">
              <superpos-loading-skeleton layout="form" [rows]="2" [status]="labels().checking"/>
            </div>
          }
          <router-outlet (activate)="routeReady.set(true)"/>
        </main>
      </div>
    </div>
  `,
})
export class App {
  protected readonly prefs = inject(Preferences);
  protected readonly session = inject(Session);
  protected readonly labels = this.prefs.labels;
  protected readonly configuration = inject(Configuration);
  protected readonly pageTitle = toSignal(inject(Router).events.pipe(
    filter(event => event instanceof NavigationEnd),
    map(event => {
      const path = event.urlAfterRedirects.split(/[?#]/)[0] ?? '';
      if (path === '/settings/fields') return 'fieldSettings' as const;
      if (path === '/suppliers') return 'suppliers' as const;
      if (path === '/inventory') return 'inventoryOverview' as const;
      if (path === '/inventory/movements') return 'stockMovements' as const;
      if (path === '/inventory/locations') return 'stockLocations' as const;
      if (path === '/inventory/receipts') return 'receiptHistory' as const;
      if (path === '/sales') return 'salesHistory' as const;
      if (path.startsWith('/sales/')) return 'saleDetail' as const;
      if (path.startsWith('/inventory/receipts/')) return 'stockReceipt' as const;
      if (path === '/inventory/receive' || path.startsWith('/inventory/receive/')) return 'receiveStock' as const;
      if (path === '/products/setup') return 'catalogueSetup' as const;
      if (path === '/products/new') return 'newProduct' as const;
      if (path.startsWith('/products/') && path.endsWith('/edit')) return 'editProduct' as const;
      return path === '/products' ? 'products' as const : 'account' as const;
    }),
  ), { initialValue: 'account' as const });
  protected readonly signingOut = signal(false);
  protected readonly signOutError = signal<IdentityError | null>(null);
  protected readonly routeReady = signal(false);
  private readonly document = inject(DOCUMENT);
  private readonly canRevealCachedPage = signal(true);

  constructor() {
    afterRenderEffect(() => {
      if (this.canRevealCachedPage()) {
        delete this.document.documentElement.dataset['identitySuspended'];
      }
    });
  }

  protected confirmSignOut(dialog: HTMLDialogElement): void {
    this.signOutError.set(null);
    dialog.showModal();
  }

  protected handleSignOutCancel(event: Event): void {
    if (this.signingOut()) event.preventDefault();
  }

  protected async signOut(dialog: HTMLDialogElement): Promise<void> {
    if (this.signingOut()) return;
    this.signOutError.set(null);
    this.signingOut.set(true);
    try {
      await this.session.signOut();
      dialog.close();
    } catch (error: unknown) {
      this.signOutError.set(identityError(error));
    } finally {
      this.signingOut.set(false);
    }
  }

  protected hideBeforeCache(): void {
    if (this.session.profile()) {
      this.document.documentElement.dataset['identitySuspended'] = 'true';
      this.canRevealCachedPage.set(false);
    }
  }

  protected async restoreFromCache(event: PageTransitionEvent): Promise<void> {
    if (event.persisted) await this.verifyConfiguration();
    this.canRevealCachedPage.set(true);
  }

  protected verifyOnReturn(): void {
    if (this.document.visibilityState === 'visible') void this.verifyConfiguration();
  }

  private async verifyConfiguration(): Promise<void> {
    await this.session.verifyVisible();
    await this.configuration.refresh();
  }
}
