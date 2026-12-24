import { Component, inject, input } from '@angular/core';
import { Preferences } from './preferences';
import { IdentityError } from './session';

@Component({
  selector: 'superpos-identity-feedback',
  template: `
    @if (error(); as value) {
      <p class="feedback error" role="alert">
        {{ labels()[value.code] || labels().unavailable }}
        @if (value.request_id) {
          <small>{{ labels().requestId }} <bdi>{{ value.request_id }}</bdi></small>
        }
      </p>
    }
  `,
})
export class IdentityFeedback {
  readonly error = input<IdentityError | null>(null);
  protected readonly labels = inject(Preferences).labels;
}
