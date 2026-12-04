import { TranslatePipe } from '../../../core/i18n/translate.pipe';
import { isValidCnpj } from '../../../core/validation/cnpj';
import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { AlertPopup, AlertPopupType } from '../../../shared/components/alert-popup/alert-popup';
import { AuthShell } from '../../../shared/components/auth-shell/auth-shell';
import { Button } from '../../../shared/components/button/button';

import { SpectrumInput } from '../../../shared/components/input/input/input';

import { SelectOption, SpectrumSelect } from '../../../shared/components/select/select';

import { BrazilCity, BrazilState, CityService } from '../../../core/services/city/city.service';

import { UserService } from '../../../core/services/user/user.service';
import { GoogleAuthService } from '../../../core/services/user/google-auth.service';
import {
  AuthApiService,
  PendingGoogleRegistration,
} from '../../../core/services/authApi/auth-api.service';
import { COMMUNITY_TERMS_VERSION, CommunityTermsService } from '../../../core/services/user/community-terms.service';
type AuthMode = 'login' | 'register';

@Component({
  selector: 'app-login-page',

  imports: [TranslatePipe,
    ReactiveFormsModule,
    AlertPopup,
    AuthShell,
    Button,
    SpectrumInput,
    SpectrumSelect,
    RouterLink,
  ],
  templateUrl: './login-page.html',
  styleUrl: './login-page.scss',
})
export class LoginPage implements OnInit {
  private readonly communityTerms = inject(CommunityTermsService);
  readonly acceptedCommunityTerms = signal(false);

  openCommunityTerms(): void {
    this.communityTerms.openRegistration(accepted => this.acceptedCommunityTerms.set(accepted));
  }

  accountType = signal<'CITIZEN' | 'PUBLIC_AGENCY'>('CITIZEN');
  chooseAccountType(type: 'CITIZEN' | 'PUBLIC_AGENCY'): void {
    this.accountType.set(type);
    const controls = this.registerForm.controls;
    controls.birthDate.setValidators(type === 'CITIZEN' ? [Validators.required] : []);
    controls.agencyCnpj.setValidators(type === 'PUBLIC_AGENCY' ? [Validators.required, control => isValidCnpj(control.value) ? null : { cnpj: true }] : []);
    controls.agencyName.setValidators(type === 'PUBLIC_AGENCY' ? [Validators.required, Validators.minLength(3), Validators.maxLength(160)] : []);
    controls.representativePosition.setValidators(type === 'PUBLIC_AGENCY' ? [Validators.required, Validators.minLength(3), Validators.maxLength(160)] : []);
    controls.authorizationReference.setValidators(type === 'PUBLIC_AGENCY' ? [Validators.required, Validators.minLength(20), Validators.maxLength(1000)] : []);
    for (const control of [controls.birthDate, controls.agencyCnpj, controls.agencyName, controls.representativePosition, controls.authorizationReference]) control.updateValueAndValidity();
  }
  private readonly formBuilder = inject(FormBuilder);
  private readonly userService = inject(UserService);
  private readonly cityService = inject(CityService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly googleAuth = inject(GoogleAuthService);
  private readonly authApiService = inject(AuthApiService);
  pendingGoogleRegistration: PendingGoogleRegistration | null = null;
  readonly isGoogleLoginAvailable = this.googleAuth.isConfigured;

  mode = signal<AuthMode>('login');

  registerStep = signal(1);

  isSubmitting = signal(false);
  isLoadingStates = signal(false);
  isLoadingCities = signal(false);

  alert = signal<{
    type: AlertPopupType;
    title: string;
    message: string;
    actionLabel: string;
  } | null>(null);

  private alertRedirectUrl: string | null = null;

  states = signal<BrazilState[]>([]);
  cities = signal<BrazilCity[]>([]);

  readonly loginForm = this.formBuilder.nonNullable.group({
    identifier: ['', Validators.required],
    password: ['', Validators.required],
  });

  readonly registerForm = this.formBuilder.nonNullable.group({
    agencyCnpj: [''], agencyName: [''], representativePosition: [''], authorizationReference: [''],
    nickname: ['', [Validators.required, Validators.pattern(/^[a-z0-9._]+$/)]],
    email: ['', [Validators.required, Validators.email]],
    birthDate: ['', Validators.required],
    password: ['', [Validators.required, Validators.minLength(10), Validators.maxLength(30)]],
    name: ['', Validators.required],
    stateId: ['', Validators.required],
    cityUser: ['', Validators.required],
  });

  ngOnInit(): void {
    const routeMode = this.route.snapshot.data['mode'];

    this.mode.set(routeMode === 'register' ? 'register' : 'login');

    if (this.mode() === 'register' && this.route.snapshot.queryParamMap?.get('google') === '1') {
      this.pendingGoogleRegistration = this.authApiService.getPendingRegistration();
      if (!this.pendingGoogleRegistration) {
        this.showAlert(
          'error',
          'Cadastro Google expirado',
          'Entre com Google novamente para continuar.',
          'Voltar ao login',
          '/login',
        );
      } else {
        const profile = this.pendingGoogleRegistration.profile;
        this.registerForm.patchValue({ email: profile.email, name: profile.name });
        this.registerForm.controls.email.disable();
      }
    }

    this.loadStates();
    this.registerForm.controls.stateId.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((stateId) => {
        this.loadCities(stateId);
      });
  }

  get isRegisterMode(): boolean {
    return this.mode() === 'register';
  }

  get stateOptions(): SelectOption[] {
    return this.states().map((state) => ({
      value: String(state.id),
      label: `${state.nome} - ${state.sigla}`,
    }));
  }

  get cityOptions(): SelectOption[] {
    const selectedState = this.selectedState;

    return this.cities().map((city) => ({
      value: selectedState ? `${city.nome} - ${selectedState.sigla}` : city.nome,
      label: city.nome,
    }));
  }

  get isCitySelectDisabled(): boolean {
    return (
      !this.registerForm.controls.stateId.value || this.isLoadingCities() || !this.cities().length
    );
  }

  goToRegister(): void {
    this.mode.set('register');
    this.registerStep.set(1);

    this.dismissAlert();
  }

  goToLogin(): void {
    this.authApiService.clearPendingRegistration();
    this.pendingGoogleRegistration = null;
    this.registerForm.controls.email.enable();
    this.mode.set('login');
    this.registerStep.set(1);

    this.dismissAlert();
  }

  goToNextRegisterStep(): void {
    const firstStepControls = [
      'nickname',
      'email',
      ...(this.accountType() === 'CITIZEN' ? (['birthDate'] as const) : []),
      'password',
    ] as const;

    firstStepControls.forEach((controlName) => {
      this.registerForm.controls[controlName].markAsTouched();
    });

    const hasInvalidField = firstStepControls.some(
      (controlName) => this.registerForm.controls[controlName].invalid,
    );

    if (!hasInvalidField) {
      this.registerStep.set(2);
    }
  }

  goToPreviousRegisterStep(): void {
    this.registerStep.set(1);
  }

  submitLogin(): void {
    this.loginForm.markAllAsTouched();

    if (this.loginForm.invalid) {
      this.showAlert(
        'error',
        'Campos obrigatorios',
        'Informe seu nome de usuario ou email e sua senha para entrar.',
      );

      return;
    }

    this.isSubmitting.set(true);

    this.userService
      .login(this.loginForm.getRawValue())
      .pipe(
        finalize(() => this.isSubmitting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (response) => {
          this.showAlert(
            'success',
            'Login realizado',
            response.message || 'Voce entrou na sua conta com sucesso.',
            'Continuar',
            '/publicacoes',
          );
        },

        error: (error: unknown) => {
          this.showAlert(
            'error',
            'Nao foi possivel entrar',
            this.getErrorMessage(error, 'Verifique seu usuario, email e senha.'),
          );
        },
      });
  }

  async loginWithGoogle(): Promise<void> {
    if (this.isSubmitting()) return;
    this.isSubmitting.set(true);
    try {
      await this.googleAuth.login();
    } catch {
      this.showAlert(
        'error',
        'Erro no login Google',
        'Não foi possível conectar ao Google. Verifique sua conexão e tente novamente.',
      );
    } finally {
      this.isSubmitting.set(false);
    }
  }

  submitRegister(): void {
    this.registerForm.markAllAsTouched();

    if (this.registerForm.invalid) {
      this.showAlert(
        'error',
        'Cadastro incompleto',
        'Preencha todos os campos obrigatorios para criar sua conta.',
      );

      return;
    }

    const {
      stateId: _stateId,
      agencyCnpj,
      agencyName,
      representativePosition,
      authorizationReference,
      birthDate,
      ...payload
    } = this.registerForm.getRawValue();
    const termsAcceptance = this.acceptedCommunityTerms()
      ? { acceptedTermsVersion: COMMUNITY_TERMS_VERSION }
      : {};
    const accountPayload = {
      ...termsAcceptance,
      ...payload,
      ...(this.accountType() === 'CITIZEN' ? { birthDate } : {}),
    };
    const agency = { accountType: this.accountType(), ...(this.accountType() === 'PUBLIC_AGENCY' ? { agencyCnpj, agencyName, representativePosition, authorizationReference } : {}) };

    this.isSubmitting.set(true);

    if (this.pendingGoogleRegistration) {
      this.authApiService
        .completeGoogleRegistration({
          registrationToken: this.pendingGoogleRegistration.registrationToken,
          ...agency,
          ...termsAcceptance,
          name: payload.name,
          nickname: payload.nickname,
          password: payload.password,
          ...(this.accountType() === 'CITIZEN' ? { birthDate } : {}),
          cityUser: payload.cityUser,
        })
        .pipe(
          finalize(() => this.isSubmitting.set(false)),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe({
          next: () => void this.router.navigate(['/publicacoes'], { replaceUrl: true }),
          error: (error: unknown) => {
            const expired = error instanceof HttpErrorResponse && error.status === 401;
            if (expired) this.authApiService.clearPendingRegistration();
            this.showAlert(
              'error',
              'Não foi possível concluir o cadastro',
              this.getErrorMessage(error, 'Verifique os dados e tente novamente.'),
              expired ? 'Voltar ao login' : 'Fechar',
              expired ? '/login' : null,
            );
          },
        });
      return;
    }

    this.userService
      .create({
        ...accountPayload,
        ...agency,
      })
      .pipe(
        finalize(() => this.isSubmitting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (response) => {
          this.showAlert('success', 'Cadastro criado', response.message, 'Entendi');
        },

        error: (error: unknown) => {
          this.showAlert(
            'error',
            'Cadastro não realizado',
            this.getErrorMessage(error, 'Verifique os dados informados e tente novamente.'),
          );
        },
      });
  }

  dismissAlert(): void {
    const redirectUrl = this.alertRedirectUrl;

    this.alert.set(null);
    this.alertRedirectUrl = null;

    if (redirectUrl) {
      void this.router.navigateByUrl(redirectUrl);
    }
  }

  fieldError(form: 'login' | 'register', controlName: string): string {
    const control =
      form === 'login' ? this.loginForm.get(controlName) : this.registerForm.get(controlName);

    if (!control || !control.touched || control.valid) {
      return '';
    }
    if (control.hasError('cnpj')) return 'Informe um CNPJ válido, numérico ou alfanumérico.';

    if (control.hasError('required')) {
      return 'Campo obrigatorio';
    }

    if (control.hasError('email')) {
      return 'Digite um email valido';
    }

    if (controlName === 'nickname' && control.hasError('pattern')) {
      return 'Use apenas letras minúsculas, números, ponto (.) ou underline (_), sem espaços.';
    }

    if (control.hasError('minlength')) {
      return controlName === 'password'
        ? 'A senha deve ter no minimo 10 caracteres'
        : `Use pelo menos ${control.getError('minlength').requiredLength} caracteres`;
    }

    if (control.hasError('maxlength')) {
      return controlName === 'password'
        ? 'A senha deve ter no maximo 30 caracteres'
        : `Use no máximo ${control.getError('maxlength').requiredLength} caracteres`;
    }

    return 'Valor invalido';
  }

  private get selectedState(): BrazilState | undefined {
    const selectedStateId = this.registerForm.controls.stateId.value;

    return this.states().find((state) => String(state.id) === selectedStateId);
  }

  private loadStates(): void {
    this.isLoadingStates.set(true);

    this.cityService
      .findStates()
      .pipe(
        finalize(() => this.isLoadingStates.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (states) => {
          this.states.set(states);
        },

        error: () => {
          this.showAlert('error', 'Estados indisponiveis', 'Nao foi possivel carregar os estados.');
        },
      });
  }

  private loadCities(stateId: string): void {
    this.cities.set([]);

    this.registerForm.controls.cityUser.setValue('');

    if (!stateId) {
      return;
    }

    this.isLoadingCities.set(true);

    this.cityService
      .findCitiesByState(stateId)
      .pipe(
        finalize(() => this.isLoadingCities.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (cities) => {
          this.cities.set(cities);
        },

        error: () => {
          this.showAlert(
            'error',
            'Municipios indisponiveis',
            'Nao foi possivel carregar os municipios.',
          );
        },
      });
  }

  private showAlert(
    type: AlertPopupType,
    title: string,
    message: string,
    actionLabel = 'Ok',
    redirectUrl: string | null = null,
  ): void {
    this.alert.set({
      type,
      title,
      message,
      actionLabel,
    });

    this.alertRedirectUrl = redirectUrl;
  }

  private getErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof Error && error.name === 'TimeoutError') {
      return 'O servidor demorou para responder. Aguarde alguns instantes e tente novamente.';
    }

    if (!(error instanceof HttpErrorResponse)) {
      return fallback;
    }

    if (error.status === 0) {
      return 'Não foi possível conectar ao servidor. Verifique sua conexão e se a API está disponível.';
    }

    const apiMessage = error.error?.message;

    if (Array.isArray(apiMessage)) {
      return apiMessage.join(' ');
    }

    if (typeof apiMessage === 'string' && apiMessage.trim()) {
      return apiMessage;
    }

    if (typeof error.error?.error === 'string' && error.error.error.trim()) {
      return error.error.error;
    }

    return fallback;
  }
}
