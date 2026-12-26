import { Component, computed, effect, inject, signal } from '@angular/core';
import { Administration, administrationError, AdministrationError, Configuration, Field, fieldLabel, Fields, placementLabel } from './administration';
import { AdministrationFeedback } from './administration-feedback';
import { LanguageSettings } from './language-settings';
import { LoadingSkeleton } from './loading-skeleton';
import { Preferences } from './preferences';
import { createSearchInput } from './search-input';

@Component({
  selector: 'superpos-field-settings',
  imports: [AdministrationFeedback, LanguageSettings, LoadingSkeleton],
  templateUrl: './field-settings.html',
})
export class FieldSettings {
  private readonly api = inject(Administration);
  protected readonly configuration = inject(Configuration);
  private readonly preferences = inject(Preferences);
  protected readonly labels = this.preferences.labels;
  protected readonly baseline = signal<Fields | null>(null);
  protected readonly edits = signal<Record<string, boolean>>({});
  private readonly search = signal('');
  protected readonly searchInput = createSearchInput(value => this.search.set(value));
  protected readonly group = signal('');
  protected readonly busy = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<AdministrationError | null>(null);
  protected readonly changes = computed(() => Object.entries(this.edits()).map(([key, enabled]) => ({ key, enabled })));
  protected readonly stale = computed(() => {
    const latest = this.configuration.fields();
    return !!latest && !!this.baseline() && latest.revision !== this.baseline()?.revision && !!this.changes().length;
  });
  protected readonly groups = computed(() => [...new Set(this.baseline()?.fields.map(field => field.group) ?? [])]);
  protected readonly matchingGroups = computed(() => {
    const term = this.search().trim().toLocaleLowerCase();
    return this.groups().filter(group => !this.group() || this.group() === group)
      .map(group => ({ group, fields: (this.baseline()?.fields ?? []).filter(field => field.group === group &&
        [field.key, field.name_english, field.name_sinhala, field.name_tamil]
          .some(value => value.toLocaleLowerCase().includes(term))) }))
      .filter(group => group.fields.length);
  });
  private readonly latestByKey = computed(() => new Map(this.configuration.fields()?.fields.map(field => [field.key, field])));
  protected readonly comparison = computed(() => this.baseline()?.fields.filter(field =>
    this.latestByKey().get(field.key)?.enabled !== field.enabled || Object.hasOwn(this.edits(), field.key)) ?? []);

  protected readonly impact = computed(() => {
    const baseline = this.baseline();
    const direct = this.edits();
    if (!baseline) return [];
    const before = new Map(baseline.fields.map(field => [field.key, field.enabled]));
    const after = (key: string) => direct[key] ?? before.get(key);
    return baseline.fields.filter(field => {
      if (Object.hasOwn(direct, field.key)) return true;
      return field.requires && (field.enabled && before.get(field.requires)) !== (after(field.key) && after(field.requires));
    }).map(field => ({
      field,
      enabled: !!after(field.key) && (!field.requires || !!after(field.requires)),
      placements: baseline.placements.filter(placement => placement.key === field.key),
    }));
  });

  constructor() {
    effect(() => {
      const latest = this.configuration.fields();
      if (latest && !this.changes().length) this.baseline.set(latest);
    });
  }

  protected label(field: Field): string {
    return fieldLabel(field, this.preferences.language());
  }

  protected placement(label: string): string {
    return placementLabel(label, this.preferences.language());
  }

  protected enabled(field: Field): boolean {
    return this.edits()[field.key] ?? field.enabled;
  }

  protected parentOff(field: Field): boolean {
    const parent = this.baseline()?.fields.find(candidate => candidate.key === field.requires);
    return !!parent && !this.enabled(parent);
  }

  protected latestEnabled(field: Field): boolean {
    return this.latestByKey().get(field.key)?.enabled ?? false;
  }

  protected set(field: Field, enabled: boolean): void {
    const next = { ...this.edits() };
    if (enabled === field.enabled) delete next[field.key];
    else next[field.key] = enabled;
    this.edits.set(next);
    this.saved.set(false);
    if (this.error()?.code !== 'stale_revision') this.error.set(null);
  }

  protected reset(dialog: HTMLDialogElement): void {
    const off = this.baseline()?.fields.filter(field => !field.enabled) ?? [];
    this.edits.set(Object.fromEntries(off.map(field => [field.key, true])));
    this.saved.set(false);
    dialog.close();
  }

  protected async useLatest(keep: boolean): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.configuration.refresh();
      if (this.configuration.error()) return;
      const latest = this.configuration.fields();
      if (!latest) return;
      const edits = this.edits();
      this.baseline.set(latest);
      this.edits.set(keep ? Object.fromEntries(latest.fields.flatMap(field => {
        const edited = edits[field.key];
        return edited !== undefined && edited !== field.enabled ? [[field.key, edited]] : [];
      })) : {});
      this.error.set(null);
      this.saved.set(false);
    } finally {
      this.busy.set(false);
    }
  }

  protected async save(): Promise<void> {
    const baseline = this.baseline();
    if (!baseline || this.stale() || this.busy() || !this.changes().length) return;
    this.busy.set(true);
    this.error.set(null);
    this.saved.set(false);
    try {
      const result = await this.api.saveFields({ revision: baseline.revision, changes: this.changes() });
      this.baseline.set(result);
      this.edits.set({});
      this.configuration.changed(result);
      this.saved.set(true);
    } catch (error: unknown) {
      const details = administrationError(error);
      this.error.set(details);
      if (details.code === 'stale_revision') await this.configuration.refresh();
    } finally {
      this.busy.set(false);
    }
  }
}
