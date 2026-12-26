import { Component, effect, ElementRef, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { ReactiveFormsModule, FormControl, FormGroup, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { administrationError, Configuration } from './administration';
import { AdministrationFeedback } from './administration-feedback';
import { quantityDisplay } from './catalogue';
import { Preferences } from './preferences';
import { Session } from './session';
import {
  AdjustmentConfirmation, AdjustmentInput, AdjustmentPreview, AdjustmentTarget, StockControlsApi, StockError,
} from './stock-controls-api';

interface PendingAdjustment { actor: string; key: string; body: AdjustmentConfirmation }
type AdjustmentKind = AdjustmentInput['kind'];

@Component({
  selector: 'superpos-stock-adjustment',
  imports: [ReactiveFormsModule, RouterLink, AdministrationFeedback],
  templateUrl: './stock-adjustment.html',
  styleUrl: './stock-controls.css',
  host: {
    '(window:online)': 'online.set(true)',
    '(window:offline)': 'online.set(false)',
  },
})
export class StockAdjustment {
  private readonly api = inject(StockControlsApi);
  private readonly session = inject(Session);
  private readonly actor = this.session.profile()?.admin_id ?? '';
  private readonly storageKey = 'superpos.pendingAdjustment.' + this.actor;
  readonly target = input<AdjustmentTarget | null>(null);
  readonly closed = output<void>();
  readonly posted = output<string>();
  protected readonly configuration = inject(Configuration);
  protected readonly labels = inject(Preferences).labels;
  protected readonly online = signal(navigator.onLine);
  protected readonly busy = signal(false);
  protected readonly pending = signal(this.readPending());
  protected readonly preview = signal<{ body: AdjustmentInput; result: AdjustmentPreview } | null>(null);
  protected readonly error = signal<StockError | null>(null);
  protected readonly current = signal<string | undefined>(undefined);
  protected readonly kind = signal<AdjustmentKind>('count');
  protected readonly form = new FormGroup({
    kind: new FormControl<AdjustmentKind>('count', { nonNullable: true }),
    condition: new FormControl<NonNullable<AdjustmentInput['condition']>>('saleable', { nonNullable: true }),
    quantity: new FormControl('', { nonNullable: true, validators: [Validators.pattern(/^(0|[1-9]\d{0,11})(\.\d{1,6})?$/)] }),
    reason: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(240)] }),
    notes: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(500)] }),
  });
  private readonly heading = viewChild<ElementRef<HTMLElement>>('adjustHeading');
  private readonly editor = viewChild<ElementRef<HTMLFormElement>>('adjustForm');

  constructor() {
    effect(() => {
      const target = this.target();
      if (!target) return;
      untracked(() => {
        if (!this.pending() && !this.busy()) {
          const kind = 'original' in target ? 'offset' : 'count';
          this.form.reset({ kind, condition: 'batch' in target ? target.condition : 'saleable', quantity: '', reason: '', notes: '' });
          this.kind.set(kind);
          this.invalidate();
          this.current.set(undefined);
        }
      });
      requestAnimationFrame(() => this.heading()?.nativeElement.focus());
    });
    effect(() => {
      this.configuration.fields()?.revision;
      this.preview.set(null);
    });
    this.form.valueChanges.subscribe(() => {
      this.kind.set(this.form.controls.kind.value);
      this.invalidate();
    });
  }

  protected disabledByFields(): boolean {
    return ['reason', 'stock_condition', 'quantity_before', 'quantity_change', 'quantity_after']
      .some(key => !this.configuration.show(key)) ||
      (this.kind() === 'dispose' && !this.configuration.show('movement_notes'));
  }

  protected async prepare(): Promise<void> {
    const target = this.target();
    if (!target || this.busy() || this.pending() || !this.online() || this.disabledByFields()) return;
    this.form.markAllAsTouched();
    const { quantity, reason, notes, condition } = this.form.getRawValue();
    const kind = this.kind();
    const cleanReason = reason.trim();
    const cleanNotes = this.configuration.show('movement_notes') ? notes.trim() : '';
    if ('batch' in target && (!quantity || this.form.controls.quantity.invalid ||
      (target.unit === 'piece' && /\.[0-9]*[1-9]/.test(quantity)) ||
      (kind !== 'count' && /^0(?:\.0+)?$/.test(quantity)))) {
      this.invalid('quantity');
      return;
    }
    if (!cleanReason || this.form.controls.reason.invalid) {
      this.invalid('reason');
      return;
    }
    if ((kind === 'dispose' && !cleanNotes) || this.form.controls.notes.invalid) {
      this.invalid('notes');
      return;
    }
    const body: AdjustmentInput = 'original' in target ? { kind: 'offset', original_movement_id: target.original, reason: cleanReason }
      : { kind, batch_id: target.batch, condition: kind === 'count' ? condition : target.condition, quantity, reason: cleanReason,
          ...(target.location && this.configuration.show('storage_location') ? { location_id: target.location } : {}) };
    if (cleanNotes) body.notes = cleanNotes;
    this.busy.set(true);
    this.error.set(null);
    try {
      const result = await this.api.preview(body);
      this.current.set(result.current_quantity);
      this.preview.set({ body, result });
    } catch (error: unknown) {
      this.error.set(administrationError(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected async confirm(): Promise<void> {
    if (!this.online() || this.busy()) return;
    let pending = this.pending();
    if (!pending) {
      const preview = this.preview();
      if (!preview || this.disabledByFields()) return;
      pending = { actor: this.actor, key: crypto.randomUUID(), body: {
        ...preview.body, revision: preview.result.revision, expected_quantity: preview.result.current_quantity,
      } };
      this.savePending(pending);
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const result = await this.api.post(pending.key, pending.body);
      this.savePending(null);
      this.preview.set(null);
      this.posted.emit(result.id);
      this.closed.emit();
    } catch (error: unknown) {
      const failure: StockError = administrationError(error);
      this.error.set(failure);
      if (failure.current_quantity !== undefined) this.current.set(failure.current_quantity);
      // A temporary outage or expired session can leave the earlier attempt unresolved.
      if (!['unavailable', 'authentication_required'].includes(failure.code)) {
        this.savePending(null);
        this.preview.set(null);
      }
    } finally {
      this.busy.set(false);
    }
  }

  protected term(value?: string): string {
    const labels: Record<string, string> = this.labels();
    return value ? labels['stock_' + value] ?? value : '—';
  }

  protected readonly quantity = quantityDisplay;

  protected dismiss(): void {
    this.invalidate();
    this.closed.emit();
  }

  private invalidate(): void {
    this.preview.set(null);
    this.error.set(null);
  }

  private invalid(name: 'quantity' | 'reason' | 'notes'): void {
    this.error.set({ code: 'stock_invalid_' + name, request_id: '' });
    this.editor()?.nativeElement.querySelector<HTMLElement>('#stock-adjust-' + name)?.focus();
  }

  private readPending(): PendingAdjustment | null {
    try {
      const value = sessionStorage.getItem(this.storageKey);
      const pending = value ? JSON.parse(value) as PendingAdjustment : null;
      return pending?.actor === this.actor && pending.key && pending.body?.revision ? pending : null;
    } catch { return null; }
  }

  private savePending(pending: PendingAdjustment | null): void {
    this.pending.set(pending);
    try {
      if (pending) sessionStorage.setItem(this.storageKey, JSON.stringify(pending));
      else sessionStorage.removeItem(this.storageKey);
    } catch { /* The pending command stays available in this view. */ }
  }
}
