import { HttpClient, provideHttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';

@Component({
  selector: 'superpos-root',
  template: `
    <main>
      <h1>Herath SuperPOS</h1>
      <p role="status">{{ status() }}</p>
    </main>
  `,
  styles: `
    main {
      max-width: 40rem;
      margin: 3rem auto;
      padding-inline: 1rem;
      font-family: system-ui, sans-serif;
    }
  `,
})
class App {
  protected readonly status = signal('Checking development API…');

  constructor() {
    inject(HttpClient).get<{ status: 'ok' }>('/readyz', { timeout: 5000 }).subscribe({
      next: ({ status }) => this.status.set(status === 'ok' ? 'Development API ready' : 'Development API unavailable'),
      error: () => this.status.set('Development API unavailable'),
    });
  }
}

void bootstrapApplication(App, { providers: [provideHttpClient()] });
