import { Component, inject, input } from '@angular/core';
import { Preferences } from './preferences';

@Component({
  selector: 'superpos-administration-feedback',
  template: `
    @if (error(); as details) {
      <p class="feedback error" role="alert">
        {{ message(details.code) }}
        @if (details.request_id) {
          <small>{{ labels().requestId }} <bdi>{{ details.request_id }}</bdi></small>
        }
      </p>
    }
  `,
})
export class AdministrationFeedback {
  readonly error = input<{ code: string; request_id: string } | null>(null);
  protected readonly labels = inject(Preferences).labels;

  protected message(code: string): string {
    const labels: Record<string, string> = this.labels();
    return Object.hasOwn(labels, code) ? labels[code] ?? this.labels().unavailable : this.labels().unavailable;
  }
}
