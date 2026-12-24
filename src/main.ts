import { provideHttpClient } from '@angular/common/http';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { Account } from './app/account';
import { App } from './app/app';
import { FieldSettings } from './app/field-settings';
import { Login } from './app/login';
import { requireAnonymous, requireSession } from './app/session';
import { Suppliers } from './app/suppliers';

void bootstrapApplication(App, {
  providers: [
    provideHttpClient(),
    provideRouter([
      { path: '', pathMatch: 'full', redirectTo: 'account' },
      { path: 'login', component: Login, canActivate: [requireAnonymous] },
      { path: 'account', component: Account, canActivate: [requireSession] },
      { path: 'settings/fields', component: FieldSettings, canActivate: [requireSession] },
      { path: 'suppliers', component: Suppliers, canActivate: [requireSession] },
      { path: '**', redirectTo: 'account' },
    ]),
  ],
});
