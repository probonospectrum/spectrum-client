import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { By } from '@angular/platform-browser';
import { Select } from 'primeng/select';
import { OAuthService } from 'angular-oauth2-oidc';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { AuthApiService } from '../../../core/services/authApi/auth-api.service';
import { CommunityTermsService } from '../../../core/services/user/community-terms.service';
import { GoogleAuthService } from '../../../core/services/user/google-auth.service';

import { CityService } from '../../../core/services/city/city.service';
import { UserService } from '../../../core/services/user/user.service';
import { LoginPage } from './login-page';

describe('LoginPage', () => {
  let component: LoginPage;
  let fixture: ComponentFixture<LoginPage>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LoginPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        {
          provide: OAuthService,
          useValue: {
            configure: () => undefined,
            setStorage: () => undefined,
            loadDiscoveryDocument: () => Promise.resolve(),
            loadDiscoveryDocumentAndTryLogin: () => Promise.resolve(),
            initLoginFlow: () => undefined,
            getIdToken: () => '',
            hasValidIdToken: () => false,
            logOut: () => undefined,
          },
        },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              data: {
                mode: 'login',
              },
            },
          },
        },
        {
          provide: CityService,
          useValue: {
            findStates: () => of([]),
            findCitiesByState: () => of([]),
          },
        },
        {
          provide: UserService,
          useValue: {
            login: () => of(null),
            create: () => of(null),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(LoginPage);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  afterEach(() => {
    fixture.destroy();
    vi.unstubAllGlobals();
  });

  it.each(['CITIZEN', 'PUBLIC_AGENCY'] as const)('shows optional terms and keeps the existing modal acceptance flow for %s', async (type) => {
    component.chooseAccountType(type);
    component.mode.set('register');
    component.registerStep.set(2);
    await fixture.whenStable();
    const checkbox = fixture.nativeElement.querySelector('#registration-community-terms') as HTMLInputElement;
    const terms = TestBed.inject(CommunityTermsService);
    expect(checkbox.checked).toBe(false);
    expect(checkbox.required).toBe(false);
    expect(fixture.nativeElement.querySelector('.community-terms-choice').textContent).toContain('(opcional)');
    fixture.nativeElement.querySelector('.community-terms-link').click();
    await fixture.whenStable();
    expect(terms.prompt()).not.toBeNull();
    expect(component.acceptedCommunityTerms()).toBe(false);
    await terms.prompt()!.accept();
    terms.prompt.set(null);
    await fixture.whenStable();
    expect(checkbox.checked).toBe(true);
    checkbox.click();
    await fixture.whenStable();
    expect(terms.prompt()).not.toBeNull();
    expect(component.acceptedCommunityTerms()).toBe(true);
    terms.prompt()!.refuse();
    terms.prompt.set(null);
    await fixture.whenStable();
    expect(checkbox.checked).toBe(false);
  });

  it('filters states and their municipalities as the user types without accents', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const findCities = vi.spyOn(TestBed.inject(CityService), 'findCitiesByState').mockReturnValue(
      of([{ id: 1, nome: 'São José dos Campos' }, { id: 2, nome: 'Campinas' }]),
    );
    component.states.set([
      { id: 35, nome: 'São Paulo', sigla: 'SP' },
      { id: 33, nome: 'Rio de Janeiro', sigla: 'RJ' },
    ]);
    component.mode.set('register');
    component.registerStep.set(2);
    await fixture.whenStable();

    const [state, city] = fixture.debugElement.queryAll(By.directive(Select));
    expect(city.componentInstance.disabled()).toBe(true);

    async function search(select: typeof state, term: string): Promise<HTMLElement[]> {
      select.componentInstance.show();
      fixture.detectChanges();
      await fixture.whenStable();
      const input = select.nativeElement.querySelector('input') as HTMLInputElement;
      input.value = term;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await fixture.whenStable();
      return Array.from(select.nativeElement.querySelectorAll('[role="option"]'));
    }

    const states = await search(state, 'sao');
    expect(states.map((option) => option.textContent?.trim())).toEqual(['São Paulo - SP']);
    states[0].click();
    await fixture.whenStable();
    expect(findCities).toHaveBeenCalledWith('35');

    const cities = await search(city, 'jose');
    expect(cities.map((option) => option.textContent?.trim())).toEqual(['São José dos Campos']);
    cities[0].click();
    await fixture.whenStable();
    expect(component.registerForm.controls.cityUser.value).toBe('São José dos Campos - SP');
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('requires a valid CNPJ and representation details only for institutional accounts', () => {
    component.chooseAccountType('PUBLIC_AGENCY');
    expect(component.registerForm.controls.agencyCnpj.invalid).toBe(true);
    component.registerForm.controls.agencyCnpj.setValue('12.ABC.345/01DE-36');
    expect(component.registerForm.controls.agencyCnpj.hasError('cnpj')).toBe(true);
    component.registerForm.controls.agencyCnpj.setValue('12.ABC.345/01DE-35');
    expect(component.registerForm.controls.agencyCnpj.valid).toBe(true);
    component.chooseAccountType('CITIZEN');
    component.registerForm.controls.agencyCnpj.setValue('');
    expect(component.registerForm.controls.agencyCnpj.valid).toBe(true);
    expect(component.registerForm.controls.authorizationReference.valid).toBe(true);
  });

  it('does not require or send a birth date for institutional accounts', () => {
    const create = vi
      .spyOn(TestBed.inject(UserService), 'create')
      .mockReturnValue(of({ message: 'created' }) as never);
    component.chooseAccountType('PUBLIC_AGENCY');
    component.registerForm.patchValue({
      nickname: 'secretaria',
      email: 'contato@prefeitura.gov.br',
      password: 'spectrum-password',
      name: 'Ana Silva',
      stateId: '29',
      cityUser: 'Salvador - BA',
      agencyCnpj: '12.ABC.345/01DE-35',
      agencyName: 'Secretaria Municipal de Serviços',
      representativePosition: 'Diretora',
      authorizationReference: 'Portaria 123/2026 https://prefeitura.gov.br/atos/123',
    });

    component.goToNextRegisterStep();
    expect(component.registerStep()).toBe(2);
    component.submitRegister();

    expect(create).toHaveBeenCalledOnce();
    expect(create.mock.calls[0][0]).not.toHaveProperty('birthDate');
    expect(create.mock.calls[0][0].cityUser).toBe('Salvador - BA');
  });

  it.each(['ana silva', 'Ana', 'ANA', 'ana-silva', 'ana@silva', 'josé', 'ana\n', ' ana', 'ana '])(
    'rejects invalid username %j and blocks both registration flows', (nickname) => {
      const create = vi.spyOn(TestBed.inject(UserService), 'create');
      const google = vi.spyOn(TestBed.inject(AuthApiService), 'completeGoogleRegistration');
      component.registerForm.patchValue({ nickname, email: 'ana@example.com', birthDate: '2000-01-01',
        password: 'spectrum-password', name: 'Ana', stateId: 'SP', cityUser: 'São Paulo' });
      component.goToNextRegisterStep();
      expect(component.registerStep()).toBe(1);
      expect(component.registerForm.controls.nickname.hasError('pattern')).toBe(true);
      expect(component.fieldError('register', 'nickname')).toContain('letras minúsculas');
      component.submitRegister();
      component.pendingGoogleRegistration = { requiresRegistration: true, registrationToken: 'test', profile: { email: 'ana@example.com', name: 'Ana' } };
      component.submitRegister();
      expect(create).not.toHaveBeenCalled();
      expect(google).not.toHaveBeenCalled();
    },
  );

  it.each(['ana', 'ana.silva', 'ana_silva', 'ana123', 'ana.silva_123'])(
    'accepts username %s', (nickname) => {
      component.registerForm.controls.nickname.setValue(nickname);
      component.registerForm.controls.nickname.markAsTouched();
      expect(component.registerForm.controls.nickname.valid).toBe(true);
      expect(component.fieldError('register', 'nickname')).toBe('');
    },
  );
  it('preenche e bloqueia o e-mail Google ao completar cadastro', () => {
    const route = TestBed.inject(ActivatedRoute);
    route.snapshot.data['mode'] = 'register';
    Object.defineProperty(route.snapshot, 'queryParamMap', {
      value: { get: () => '1' },
      configurable: true,
    });
    vi.spyOn(TestBed.inject(AuthApiService), 'getPendingRegistration').mockReturnValue({
      requiresRegistration: true,
      registrationToken: 'pending-token',
      profile: { email: 'google@example.com', name: 'Google User' },
    });
    const registrationFixture = TestBed.createComponent(LoginPage);
    const page = registrationFixture.componentInstance;
    registrationFixture.detectChanges();
    expect(page.registerForm.controls.email.disabled).toBe(true);
    expect(page.registerForm.getRawValue().email).toBe('google@example.com');
    expect(page.registerForm.getRawValue().name).toBe('Google User');
  });

  it('envia o formulário Google ao endpoint de conclusão, sem chamar cadastro comum', () => {
    component.pendingGoogleRegistration = {
      requiresRegistration: true,
      registrationToken: 'pending-token',
      profile: { email: 'google@example.com', name: 'Teste' },
    };
    component.registerForm.patchValue({
      name: 'Teste',
      nickname: 'teste',
      email: 'google@example.com',
      password: 'spectrum-password',
      birthDate: '2000-01-01',
      stateId: '29',
      cityUser: 'Salvador - BA',
    });
    const api = vi
      .spyOn(TestBed.inject(AuthApiService), 'completeGoogleRegistration')
      .mockReturnValue(throwError(() => new Error('test failure')));
    const normalSignup = vi.spyOn(TestBed.inject(UserService), 'create');
    component.submitRegister();
    expect(api).toHaveBeenCalledWith({
      accountType: 'CITIZEN',
      registrationToken: 'pending-token',
      name: 'Teste',
      nickname: 'teste',
      password: 'spectrum-password',
      birthDate: '2000-01-01',
      cityUser: 'Salvador - BA',
    });
    expect(normalSignup).not.toHaveBeenCalled();
    expect(component.isSubmitting()).toBe(false);
    expect(component.alert()?.title).toBe('Não foi possível concluir o cadastro');
  });

  it('mostra falhas ao abrir o Google e libera uma nova tentativa', async () => {
    vi.spyOn(TestBed.inject(GoogleAuthService), 'login').mockRejectedValue(new Error('offline'));
    await component.loginWithGoogle();
    expect(component.alert()?.title).toBe('Erro no login Google');
    expect(component.isSubmitting()).toBe(false);
  });
});
