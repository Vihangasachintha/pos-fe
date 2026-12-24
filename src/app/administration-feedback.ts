import { Component, inject, input } from '@angular/core';
import type { AdministrationError } from './administration';
import { Preferences } from './preferences';

@Component({
  selector: 'superpos-administration-feedback',
  template: `
    @if (error(); as details) {
      <p class="feedback error" role="alert">
        {{ labels()[details.code] || labels().unavailable }}
        @if (details.request_id) {
          <small>{{ labels().requestId }} <bdi>{{ details.request_id }}</bdi></small>
        }
      </p>
    }
  `,
})
export class AdministrationFeedback {
  readonly error = input<AdministrationError | null>(null);
  protected readonly labels = inject(Preferences).labels;
}
