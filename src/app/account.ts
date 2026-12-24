import { DOCUMENT } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { IdentityFeedback } from './identity-feedback';
import { Language, languages, Preferences } from './preferences';
import { identityError, IdentityError, Profile, ProfilePatch, Session } from './session';

function editValues(profile: Profile) {
  return {
    full_name: profile.full_name,
    email_address: profile.email_address ?? '',
    phone_number: profile.phone_number ?? '',
    preferred_language: profile.preferred_language,
    current_password: '',
  };
}

@Component({
  selector: 'superpos-account',
  imports: [ReactiveFormsModule, IdentityFeedback],
  templateUrl: './account.html',
})
export class Account {
  protected readonly session = inject(Session);
  protected readonly prefs = inject(Preferences);
  protected readonly labels = this.prefs.labels;
  protected readonly languages = languages;
  private readonly document = inject(DOCUMENT);
  private readonly forms = inject(NonNullableFormBuilder);
  private readonly initial = this.session.profile()!;
  private readonly baseline = signal(editValues(this.initial));

  protected readonly detailsForm = this.forms.group({
    full_name: [this.initial.full_name, Validators.required],
    email_address: [this.initial.email_address ?? '', Validators.email],
    phone_number: [this.initial.phone_number ?? ''],
    preferred_language: this.forms.control<Language>(this.initial.preferred_language),
    current_password: [''],
  });
  protected readonly passwordForm = this.forms.group({
    current_password: ['', Validators.required],
    new_password: ['', Validators.required],
    confirmation: ['', Validators.required],
  });
  private readonly draft = toSignal(this.detailsForm.valueChanges, { initialValue: this.detailsForm.getRawValue() });
  protected readonly contactChanged = computed(() =>
    this.draft().email_address !== this.baseline().email_address ||
    this.draft().phone_number !== this.baseline().phone_number);
  protected readonly detailsChanged = computed(() => this.contactChanged() ||
    this.draft().full_name !== this.baseline().full_name ||
    this.draft().preferred_language !== this.baseline().preferred_language);
  protected readonly busy = signal<'details' | 'password' | null>(null);
  protected readonly profileError = signal<IdentityError | null>(null);
  protected readonly passwordError = signal<IdentityError | null>(null);
  protected readonly profileNotice = signal<'required' | 'saved' | null>(null);
  protected readonly passwordNotice = signal<'required' | 'passwordRule' | 'passwordMatch' | 'passwordChanged' | null>(null);

  constructor() {
    this.detailsForm.controls.preferred_language.valueChanges.pipe(takeUntilDestroyed())
      .subscribe(language => this.prefs.setLanguage(language));
  }

  protected formatLogin(instant: string | null): string {
    if (!instant) return this.labels().unavailableValue;
    return new Intl.DateTimeFormat(this.prefs.language(), {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Colombo',
    }).format(new Date(instant));
  }

  private focus(id: string): void {
    this.document.getElementById(id)?.focus();
  }

  protected async save(): Promise<void> {
    if (this.busy() || !this.detailsChanged()) return;
    this.profileError.set(null);
    this.profileNotice.set(null);
    const draft = this.detailsForm.getRawValue();
    if (!draft.full_name.trim() || this.detailsForm.controls.email_address.invalid ||
        (this.contactChanged() && !draft.current_password)) {
      this.detailsForm.markAllAsTouched();
      this.profileNotice.set('required');
      this.focus(!draft.full_name.trim() ? 'profile-full_name'
        : this.detailsForm.controls.email_address.invalid ? 'profile-email_address' : 'profile-current_password');
      return;
    }
    const before = this.baseline();
    const patch: ProfilePatch = {};
    if (draft.full_name !== before.full_name) patch.full_name = draft.full_name;
    if (draft.email_address !== before.email_address) patch.email_address = draft.email_address;
    if (draft.phone_number !== before.phone_number) patch.phone_number = draft.phone_number;
    if (draft.preferred_language !== before.preferred_language) patch.preferred_language = draft.preferred_language;
    if (this.contactChanged()) patch.current_password = draft.current_password;

    this.busy.set('details');
    try {
      const profile = await this.session.update(patch);
      const saved = editValues(profile);
      this.baseline.set(saved);
      // Save returns canonical values while preserving any edits made during the request.
      const latest = this.detailsForm.getRawValue();
      this.detailsForm.patchValue({
        full_name: latest.full_name === draft.full_name ? saved.full_name : latest.full_name,
        email_address: latest.email_address === draft.email_address ? saved.email_address : latest.email_address,
        phone_number: latest.phone_number === draft.phone_number ? saved.phone_number : latest.phone_number,
        current_password: '',
      });
      this.profileNotice.set('saved');
    } catch (error: unknown) {
      const details = identityError(error);
      this.profileError.set(details);
      if (details.code === 'reauthentication_required') {
        this.detailsForm.controls.current_password.reset();
        this.focus('profile-current_password');
      } else if (details.field) {
        this.focus('profile-' + details.field);
      }
    } finally {
      this.busy.set(null);
    }
  }

  protected async changePassword(): Promise<void> {
    if (this.busy()) return;
    this.passwordError.set(null);
    this.passwordNotice.set(null);
    const { current_password, new_password, confirmation } = this.passwordForm.getRawValue();
    if (!current_password || [...new_password].length < 15 || confirmation !== new_password) {
      this.passwordForm.markAllAsTouched();
      if (!current_password) {
        this.passwordNotice.set('required');
        this.focus('password-current_password');
      } else if ([...new_password].length < 15) {
        this.passwordNotice.set('passwordRule');
        this.focus('password-new_password');
      } else {
        this.passwordNotice.set('passwordMatch');
        this.focus('password-confirmation');
      }
      return;
    }
    this.busy.set('password');
    try {
      await this.session.update({ current_password, new_password });
      this.passwordForm.reset();
      this.passwordNotice.set('passwordChanged');
    } catch (error: unknown) {
      const details = identityError(error);
      this.passwordError.set(details);
      if (details.code === 'reauthentication_required') {
        this.passwordForm.controls.current_password.reset();
        this.focus('password-current_password');
      } else if (details.field) {
        this.focus('password-' + details.field);
      }
    } finally {
      this.busy.set(null);
    }
  }
}
