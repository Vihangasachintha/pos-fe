import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { IdentityFeedback } from './identity-feedback';
import { Preferences } from './preferences';
import { identityError, IdentityError, Session } from './session';

@Component({
  selector: 'superpos-login',
  imports: [ReactiveFormsModule, IdentityFeedback],
  template: `
    <section class="panel login-panel" aria-labelledby="login-title">
      <h1 id="login-title">{{ labels().signIn }}</h1>
      <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <label for="login-username">{{ labels().username }}</label>
        <input #username id="login-username" formControlName="username" autocomplete="username"
          maxlength="128" required [attr.aria-invalid]="form.controls.username.invalid && form.controls.username.touched"
          [attr.aria-describedby]="error() ? 'login-feedback' : null">
        <label for="login-password">{{ labels().password }}</label>
        <input #password id="login-password" formControlName="password" type="password"
          autocomplete="current-password" maxlength="256" required
          [attr.aria-invalid]="form.controls.password.invalid && form.controls.password.touched"
          [attr.aria-describedby]="error() ? 'login-feedback' : null">
        <div id="login-feedback">
          @if (missing()) { <p class="feedback error" role="alert">{{ labels().required }}</p> }
          <superpos-identity-feedback [error]="error() ?? session.notice()"/>
        </div>
        <button class="primary" type="submit" [disabled]="busy()">
          {{ busy() ? labels().working : labels().signIn }}
        </button>
      </form>
    </section>
  `,
})
export class Login {
  protected readonly session = inject(Session);
  protected readonly labels = inject(Preferences).labels;
  private readonly route = inject(ActivatedRoute);
  private readonly usernameInput = viewChild.required<ElementRef<HTMLInputElement>>('username');
  private readonly passwordInput = viewChild.required<ElementRef<HTMLInputElement>>('password');

  protected readonly form = inject(NonNullableFormBuilder).group({
    username: ['', Validators.required],
    password: ['', Validators.required],
  });
  protected readonly busy = signal(false);
  protected readonly missing = signal(false);
  protected readonly error = signal<IdentityError | null>(null);

  protected async submit(): Promise<void> {
    if (this.busy()) return;
    const { username, password } = this.form.getRawValue();
    this.error.set(null);
    this.missing.set(!username.trim() || !password);
    if (this.missing()) {
      this.form.markAllAsTouched();
      (!username.trim() ? this.usernameInput() : this.passwordInput()).nativeElement.focus();
      return;
    }
    this.busy.set(true);
    try {
      await this.session.signIn(username, password, this.route.snapshot.queryParamMap.get('returnTo'));
    } catch (error: unknown) {
      this.error.set(identityError(error));
      this.passwordInput().nativeElement.focus();
    } finally {
      this.form.controls.password.reset();
      this.busy.set(false);
    }
  }
}
