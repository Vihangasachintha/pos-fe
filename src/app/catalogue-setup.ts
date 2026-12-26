import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { administrationError, AdministrationError, Configuration } from './administration';
import { AdministrationFeedback } from './administration-feedback';
import { brandKeys, CatalogueApi, categoryKeys, Classification, classificationVisible, Directory, Reassignment } from './catalogue';
import { CatalogueChoice } from './catalogue-choice';
import { LoadingSkeleton } from './loading-skeleton';
import { Preferences } from './preferences';
import { createSearchInput } from './search-input';

type Key = typeof categoryKeys[number] | typeof brandKeys[number];
type Mode = 'edit' | 'delete' | 'reassign';

function classificationValues(item: Classification | null): Record<Key, string> {
  return {
    category_name_english: item?.en ?? '', category_name_sinhala: item?.si ?? '', category_name_tamil: item?.ta ?? '',
    brand_name: item?.brand_name ?? '', brand_name_sinhala: item?.brand_name_sinhala ?? '',
    brand_name_tamil: item?.brand_name_tamil ?? '',
  };
}

@Component({
  selector: 'superpos-classification-directory',
  imports: [AdministrationFeedback, CatalogueChoice, ReactiveFormsModule, LoadingSkeleton],
  templateUrl: './classification-directory.html',
})
export class ClassificationDirectory {
  readonly kind = input.required<Directory>();
  private readonly api = inject(CatalogueApi);
  protected readonly configuration = inject(Configuration);
  protected readonly labels = inject(Preferences).labels;
  protected readonly isCategory = computed(() => this.kind() === 'categories');
  protected readonly heading = computed(() => this.isCategory() ? this.labels().categories : this.labels().brands);
  protected readonly fields = computed(() => this.isCategory()
    ? categoryKeys.filter(key => this.configuration.show(key))
    : this.configuration.show('brand_name') ? brandKeys : []);
  protected readonly canReassign = computed(() => this.configuration.show(this.isCategory() ? 'category' : 'brand'));
  protected readonly rows = signal<Classification[]>([]);
  protected readonly total = signal(0);
  protected readonly cursorStack = signal<(string | undefined)[]>([undefined]);
  protected readonly next = signal<string | null>(null);
  protected readonly query = signal('');
  protected readonly searchInput = createSearchInput(value => {
    this.query.set(value);
    this.cursorStack.set([undefined]);
  });
  protected readonly loading = signal(false);
  protected readonly listError = signal<AdministrationError | null>(null);
  protected readonly error = signal<AdministrationError | null>(null);
  protected readonly busy = signal(false);
  protected readonly notice = signal('');
  protected readonly selected = signal<Classification | null>(null);
  protected readonly mode = signal<Mode>('edit');
  protected readonly target = signal('');
  protected readonly preview = signal<Reassignment | null>(null);
  private readonly refresh = signal(0);
  protected readonly form = new FormGroup({
    category_name_english: new FormControl('', { nonNullable: true }),
    category_name_sinhala: new FormControl('', { nonNullable: true }),
    category_name_tamil: new FormControl('', { nonNullable: true }),
    brand_name: new FormControl('', { nonNullable: true }),
    brand_name_sinhala: new FormControl('', { nonNullable: true }),
    brand_name_tamil: new FormControl('', { nonNullable: true }),
  });

  constructor() {
    let revision: string | undefined;
    effect(onCleanup => {
      if (!this.configuration.ready()) return;
      const version = this.configuration.fields()?.revision;
      if (revision && revision !== version) {
        this.searchInput.reset();
        this.query.set('');
        this.cursorStack.set([undefined]);
        this.preview.set(null);
      }
      revision = version;
      const kind = this.kind();
      if (!classificationVisible(this.configuration, kind)) return;
      this.refresh();
      const query = this.query().trim();
      const cursor = this.cursorStack().at(-1);
      let current = true;
      this.loading.set(true);
      this.listError.set(null);
      onCleanup(() => { current = false; });
      void this.api.directory(kind, query, cursor).then(page => {
        if (!current) return;
        this.rows.set(page.items);
        this.next.set(page.next_cursor);
        this.total.set(page.total);
      }).catch((error: unknown) => {
        if (current) this.listError.set(administrationError(error));
      }).finally(() => {
        if (current) this.loading.set(false);
      });
    });
  }

  protected retry(): void { this.refresh.update(value => value + 1); }
  protected name(item: Classification): string { return this.api.classification(item); }

  protected fieldLabel(field: Key): string {
    if (field === 'brand_name_sinhala' || field === 'brand_name_tamil') return this.labels()[field];
    return this.configuration.label(field);
  }

  protected navigate(forward: boolean): void {
    const cursor = this.next();
    if (forward && cursor) this.cursorStack.update(values => [...values, cursor]);
    if (!forward && this.cursorStack().length > 1) this.cursorStack.update(values => values.slice(0, -1));
  }

  protected open(dialog: HTMLDialogElement, mode: Mode, item?: Classification): void {
    this.selected.set(item ?? null);
    this.mode.set(mode);
    this.error.set(null);
    this.preview.set(null);
    this.target.set('');
    this.notice.set('');
    this.form.setValue(classificationValues(item ?? null));
    dialog.showModal();
  }

  protected changeTarget(id: string): void {
    this.target.set(id);
    this.preview.set(null);
    this.error.set(null);
  }

  protected async showPreview(): Promise<void> {
    const item = this.selected();
    const target = this.target();
    if (!item || !target || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      this.preview.set(await this.api.previewReassignment(this.kind(), item.id, target));
    } catch (error: unknown) {
      this.error.set(administrationError(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected async submit(dialog: HTMLDialogElement): Promise<void> {
    if (this.busy() || !this.fields().length) return;
    const item = this.selected();
    const mode = this.mode();
    this.busy.set(true);
    this.error.set(null);
    try {
      if (mode === 'edit') {
        const initial = classificationValues(item);
        const values = this.form.getRawValue();
        const changed = this.fields().filter(key => values[key].trim() !== initial[key]);
        if (!changed.length && item) { dialog.close(); return; }
        const update = Object.fromEntries(changed.map(key => [key, values[key].trim()]));
        await this.api.saveClassification(this.kind(), update, item);
      } else if (mode === 'delete' && item) {
        await this.api.deleteClassification(this.kind(), item);
      } else if (mode === 'reassign' && item && this.preview() && this.target()) {
        await this.api.reassign(this.kind(), item.id, { revision: this.preview()!.revision, target_id: this.target() });
      } else {
        return;
      }
      this.notice.set(this.labels().saved);
      this.retry();
      dialog.close();
    } catch (error: unknown) {
      const details = administrationError(error);
      this.error.set(details);
      if (details.code === 'stale_revision') this.preview.set(null);
      const field = Array.from(dialog.querySelectorAll<HTMLInputElement>('input')).find(input => input.name === details.field);
      field?.focus();
    } finally {
      this.busy.set(false);
    }
  }

  protected cancel(event: Event): void { if (this.busy()) event.preventDefault(); }
}

@Component({
  selector: 'superpos-catalogue-setup',
  imports: [RouterLink, ClassificationDirectory, AdministrationFeedback, LoadingSkeleton],
  template: `
    @if (configuration.error(); as failure) {
      <div class="panel admin-panel">
        <superpos-administration-feedback [error]="failure"/>
        <button class="secondary" type="button" (click)="configuration.refresh()">{{ labels().retry }}</button>
      </div>
    }
    @if (configuration.ready()) {
      <div class="panel admin-panel">
        <a class="secondary catalogue-link" routerLink="/products">{{ labels().backToProducts }}</a>
      </div>
      <div class="admin-grid catalogue-directories">
        <superpos-classification-directory kind="categories"/>
        <superpos-classification-directory kind="brands"/>
      </div>
    } @else if (!configuration.error()) {
      <div class="panel admin-panel">
        <superpos-loading-skeleton layout="list"/>
      </div>
    }`,
})
export class CatalogueSetup {
  protected readonly configuration = inject(Configuration);
  protected readonly labels = inject(Preferences).labels;
}
