import { Component, computed, inject, input } from '@angular/core';
import { Preferences } from './preferences';

@Component({
  selector: 'superpos-loading-skeleton',
  template: `
    <p class="loading-status" role="status">{{ status() ?? labels().loadingContent }}</p>
    <div aria-busy="true">
      <div aria-hidden="true" [class]="'skeleton-' + layout()">
        @if (layout() === 'table') {
          <div class="skeleton-row skeleton-header">
            <span></span><span></span><span></span><span></span>
          </div>
        }
        @for (row of placeholders(); track row) {
          <div class="skeleton-row">
            <span></span>
            @if (layout() !== 'list') { <span></span> }
            @if (layout() === 'table') { <span></span><span></span> }
          </div>
        }
      </div>
    </div>
  `,
  styleUrl: './loading-skeleton.css',
})
export class LoadingSkeleton {
  readonly layout = input<'table' | 'list' | 'form' | 'details'>('table');
  readonly rows = input(4);
  readonly status = input<string>();
  protected readonly labels = inject(Preferences).labels;
  protected readonly placeholders = computed(() => Array.from({ length: this.rows() }, (_, index) => index));
}
