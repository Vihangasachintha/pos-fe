import { DOCUMENT } from '@angular/common';
import { afterNextRender, Component, computed, DestroyRef, effect, inject, Injector, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Administration, administrationError, AdministrationError, Configuration, Supplier, SupplierCreate, SupplierPage, SupplierPatch, SupplierQuery } from './administration';
import { AdministrationFeedback } from './administration-feedback';
import { LoadingSkeleton } from './loading-skeleton';
import { Preferences } from './preferences';
import { createSearchInput } from './search-input';

const editorFields = [
  { key: 'supplier_name', max: 120, type: 'text' },
  { key: 'company_name', max: 120, type: 'text' },
  { key: 'contact_person', max: 120, type: 'text' },
  { key: 'phone_number', max: 32, type: 'tel' },
  { key: 'alternative_phone_number', max: 32, type: 'tel' },
  { key: 'email_address', max: 254, type: 'email' },
  { key: 'street_address', max: 250, type: 'text' },
  { key: 'city', max: 120, type: 'text' },
  { key: 'notes', max: 2000, type: 'textarea' },
] as const;
type EditorKey = typeof editorFields[number]['key'];
type EditorValues = Record<EditorKey, string>;
const columns = ['supplier_name', 'company_name', 'contact_person', 'phone_number', 'email_address', 'supplier_status'] as const;
const searchFields = ['supplier_name', 'company_name', 'phone_number', 'email_address'] as const;
type Mode = 'create' | 'detail' | 'edit';

function flag(key: EditorKey): string { return key === 'notes' ? 'supplier_notes' : key; }

function editorValues(item: Supplier | null): EditorValues {
  return Object.fromEntries(editorFields.map(({ key }) => [key, item?.[key] ?? ''])) as EditorValues;
}

@Component({
  selector: 'superpos-suppliers',
  imports: [AdministrationFeedback, ReactiveFormsModule, RouterLink, LoadingSkeleton],
  templateUrl: './suppliers.html',
})
export class Suppliers {
  private readonly api = inject(Administration);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  protected readonly configuration = inject(Configuration);
  protected readonly labels = inject(Preferences).labels;
  protected readonly listFields = computed(() => columns.filter(key => this.configuration.show(key)));
  protected readonly searchFields = computed(() => searchFields.filter(key => this.configuration.show(key)));
  protected readonly fields = computed(() => editorFields.filter(({ key }) => this.configuration.show(flag(key))));
  protected readonly canCreate = computed(() => this.configuration.show('supplier_name') || this.configuration.show('company_name'));
  protected readonly query = signal('');
  protected readonly searchInput = createSearchInput(value => {
    this.query.set(value);
    this.cursors.set([null]);
  });
  protected readonly status = signal<NonNullable<SupplierQuery['status']> | ''>('');
  protected readonly cursors = signal<(string | null)[]>([null]);
  protected readonly page = signal<SupplierPage | null>(null);
  protected readonly loading = signal(false);
  protected readonly listError = signal<AdministrationError | null>(null);
  protected readonly mode = signal<Mode>('detail');
  protected readonly selected = signal<Supplier | null>(null);
  protected readonly currentID = signal<string | null>(null);
  protected readonly latest = signal<Supplier | null>(null);
  protected readonly detailLoading = signal(false);
  protected readonly error = signal<AdministrationError | null>(null);
  protected readonly validation = signal<EditorKey | null>(null);
  protected readonly busy = signal(false);
  protected readonly notice = signal(false);
  protected readonly deactivation = signal(false);
  private readonly reload = signal(0);
  private readonly fieldsRevision = computed(() => this.configuration.fields()?.revision);
  private lastSearchFields = '';
  private detailRequest = 0;
  private opener: HTMLElement | null = null;
  private readonly savedValues = signal(editorValues(null));

  protected readonly editor = new FormGroup(Object.fromEntries(editorFields.map(({ key }) =>
    [key, new FormControl('', { nonNullable: true })])) as Record<EditorKey, FormControl<string>>);
  private readonly values = toSignal(this.editor.valueChanges, { initialValue: this.editor.getRawValue() });
  protected readonly changed = computed(() => this.fields().filter(({ key }) =>
    (this.values()[key] ?? '') !== this.savedValues()[key]).map(({ key }) => key));

  constructor() {
    this.editor.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.validation.set(null);
      if (this.error()?.code !== 'stale_revision') this.error.set(null);
    });

    effect(onCleanup => {
      this.reload();
      if (!this.fieldsRevision()) return;
      const available = this.searchFields().join();
      if (available !== this.lastSearchFields) {
        this.lastSearchFields = available;
        this.searchInput.reset();
        this.query.set('');
        this.cursors.set([null]);
      }
      if (!this.configuration.show('supplier_status') && this.status()) {
        this.status.set('');
        this.cursors.set([null]);
      }
      const cursor = this.cursors().at(-1);
      const query: SupplierQuery = {};
      if (this.query().trim()) query.q = this.query().trim();
      if (this.status()) query.status = this.status() as SupplierQuery['status'];
      if (cursor) query.cursor = cursor;
      this.loading.set(true);
      this.listError.set(null);
      let current = true;
      onCleanup(() => { current = false; });
      void this.api.suppliers(query).then(page => {
        if (current) this.page.set(page);
      }).catch((error: unknown) => {
        if (current) this.listError.set(administrationError(error));
      }).finally(() => {
        if (current) this.loading.set(false);
      });
    });

    let previousFields: string | undefined;
    effect(() => {
      const revision = this.fieldsRevision();
      const id = this.currentID();
      if (revision !== previousFields && id && this.mode() === 'detail') void this.loadDetail(id);
      previousFields = revision;
    });
    inject(DestroyRef).onDestroy(() => { this.detailRequest++; });
  }

  protected label(key: EditorKey | typeof columns[number]): string {
    return this.configuration.label(key === 'notes' ? flag(key) : key);
  }

  protected setStatus(value: string): void {
    if (value === '' || value === 'active' || value === 'inactive') {
      this.status.set(value);
      this.cursors.set([null]);
    }
  }

  protected navigate(next: boolean): void {
    const cursor = this.page()?.next_cursor;
    if (next && cursor) this.cursors.update(list => [...list, cursor]);
    if (!next && this.cursors().length > 1) this.cursors.update(list => list.slice(0, -1));
  }

  protected refreshList(): void { this.reload.update(value => value + 1); }

  protected link(key: EditorKey, value: string): string | null {
    if ((key === 'phone_number' || key === 'alternative_phone_number') && /^\+?[0-9][0-9 ()-]*$/.test(value)) {
      return 'tel:' + value.replace(/[^+0-9]/g, '');
    }
    return key === 'email_address' ? 'mailto:' + encodeURIComponent(value).replace('%40', '@') : null;
  }

  protected open(dialog: HTMLDialogElement, item?: Supplier): void {
    const opener = this.document.activeElement;
    this.opener = opener instanceof HTMLElement ? opener : null;
    this.notice.set(false);
    this.error.set(null);
    this.latest.set(null);
    this.currentID.set(item?.id ?? null);
    this.selected.set(null);
    this.mode.set(item ? 'detail' : 'create');
    if (item) void this.loadDetail(item.id);
    else {
      this.resetEditor(null);
      this.focusEditor();
    }
    dialog.showModal();
  }

  protected closed(dialog: HTMLDialogElement): void {
    if (dialog.open) return;
    this.detailRequest++;
    this.detailLoading.set(false);
    this.currentID.set(null);
    this.selected.set(null);
    this.deactivation.set(false);
    this.latest.set(null);
    this.resetEditor(null);
    const opener = this.opener;
    this.opener = null;
    if (!opener?.isConnected) this.document.getElementById('supplier-search')?.focus();
  }

  protected cancelDialog(event: Event): void {
    if (this.busy()) event.preventDefault();
  }

  protected async loadDetail(id: string): Promise<void> {
    const request = ++this.detailRequest;
    this.detailLoading.set(true);
    this.error.set(null);
    try {
      const supplier = await this.api.supplier(id);
      if (request === this.detailRequest) this.selected.set(supplier);
    } catch (error: unknown) {
      if (request === this.detailRequest) this.error.set(administrationError(error));
    } finally {
      if (request === this.detailRequest) this.detailLoading.set(false);
    }
  }

  protected edit(): void {
    const item = this.selected();
    if (!item) return;
    this.mode.set('edit');
    this.notice.set(false);
    this.resetEditor(item);
    this.error.set(null);
    this.latest.set(null);
    this.focusEditor();
  }

  private resetEditor(item: Supplier | null): void {
    const values = editorValues(item);
    this.savedValues.set(values);
    this.editor.reset(values);
    this.validation.set(null);
  }

  private focusEditor(field?: EditorKey): void {
    afterNextRender(() => {
      const key = field ?? this.fields()[0]?.key;
      if (key) this.document.getElementById('supplier-' + key)?.focus();
    }, { injector: this.injector });
  }

  protected cancelEdit(dialog: HTMLDialogElement): void {
    if (this.mode() === 'create') dialog.close();
    else {
      this.mode.set('detail');
      this.error.set(null);
      this.latest.set(null);
      const id = this.currentID();
      if (id) void this.loadDetail(id);
    }
  }

  protected rebase(): void {
    const latest = this.latest();
    if (!latest) return;
    const old = this.editor.getRawValue();
    const edits = this.changed();
    this.selected.set(latest);
    this.resetEditor(latest);
    for (const key of edits) this.editor.controls[key].setValue(old[key]);
    this.error.set(null);
    this.latest.set(null);
    this.focusEditor();
  }

  protected async save(confirmed = false): Promise<void> {
    const creating = this.mode() === 'create';
    const item = this.selected();
    if (this.busy() || (!creating && !item) || (creating && !this.canCreate()) ||
        this.error()?.code === 'stale_revision') return;
    const raw = this.editor.getRawValue();
    const changes: Partial<Record<EditorKey, string>> = {};
    for (const key of this.changed()) changes[key] = raw[key].trim();
    if (creating && !changes.supplier_name && !changes.company_name) {
      const key = this.configuration.show('supplier_name') ? 'supplier_name' : 'company_name';
      this.validation.set(key);
      this.focusEditor(key);
      return;
    }
    if (!Object.keys(changes).length) return;

    this.busy.set(true);
    this.error.set(null);
    const confirmation = confirmed ? { confirm_duplicate: true } : {};
    try {
      const saved = item
        ? await this.api.updateSupplier(item.id, { revision: item.revision, ...changes, ...confirmation } as SupplierPatch)
        : await this.api.createSupplier({ ...changes, ...confirmation } as SupplierCreate);
      this.accept(saved);
    } catch (error: unknown) {
      await this.handleSaveError(error, item);
    } finally {
      this.busy.set(false);
    }
  }

  protected async changeStatus(status: 'active' | 'inactive'): Promise<void> {
    const item = this.selected();
    if (!item || this.busy() || !this.configuration.show('supplier_status')) return;
    this.busy.set(true);
    this.deactivation.set(false);
    this.error.set(null);
    try {
      this.accept(await this.api.updateSupplier(item.id, { revision: item.revision, supplier_status: status }));
    } catch (error: unknown) {
      await this.handleSaveError(error, item);
    } finally {
      this.busy.set(false);
    }
  }

  private accept(saved: Supplier): void {
    this.selected.set(saved);
    this.currentID.set(saved.id);
    this.mode.set('detail');
    this.notice.set(true);
    this.refreshList();
  }

  private async handleSaveError(error: unknown, item: Supplier | null): Promise<void> {
    const failure = administrationError(error);
    this.error.set(failure);
    if (failure.code === 'stale_revision' && item) {
      try {
        const latest = await this.api.supplier(item.id);
        if (this.mode() === 'detail') this.selected.set(latest);
        else this.latest.set(latest);
      } catch {
        // Preserve the draft and original conflict until a refresh succeeds.
      }
    } else if (failure.field && editorFields.some(field => field.key === failure.field)) {
      this.focusEditor(failure.field as EditorKey);
    }
    if (failure.code === 'field_hidden') await this.configuration.refresh();
  }

  protected async refreshConflict(): Promise<void> {
    const item = this.selected();
    if (!item || this.busy()) return;
    this.busy.set(true);
    try {
      this.latest.set(await this.api.supplier(item.id));
    } catch (error: unknown) {
      this.error.set(administrationError(error));
    } finally {
      this.busy.set(false);
    }
  }
}
