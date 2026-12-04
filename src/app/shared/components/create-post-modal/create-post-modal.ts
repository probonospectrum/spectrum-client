import { CommunityTermsService } from '../../../core/services/user/community-terms.service';
import { CONTENT_REVIEW_MESSAGE, requiresContentReview } from '../../../core/content-policy/content-policy';
import { TranslatePipe } from '../../../core/i18n/translate.pipe';
import { UserAvatar } from '../user-avatar/user-avatar';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  DestroyRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { catchError, defer, finalize, forkJoin, map, of, switchMap, Subject, timer } from 'rxjs';
import {
  BrazilCity,
  BrazilState,
  LocalityService,
} from '../../../core/services/locality/locality.service';
import {
  CreateOccurrenceEvidencePayload,
  NearbyOccurrence,
  NearbyOccurrenceCriteria,
  OccurrenceCategory,
  OccurrenceAgencyOption,
  OccurrenceImportance,
  PostService,
  SpectrumPost,
} from '../../../core/services/posts/post.service';
import { LoggedUser } from '../../../core/services/user/user.service';
import { SpectrumSelect } from '../select/select';
import { LoadingIndicator } from '../loading-indicator/loading-indicator';

import { IMPORTANCE_GUIDANCE } from '../../../core/services/posts/occurrence-flow';

interface SelectedEvidence {
  file: File;
  type: 'IMAGE' | 'VIDEO';
}

@Component({
  selector: 'app-create-post-modal',
  imports: [TranslatePipe, UserAvatar, CommonModule, FormsModule, LoadingIndicator, SpectrumSelect],
  templateUrl: './create-post-modal.html',
  styleUrl: './create-post-modal.scss',
})
export class CreatePostModal implements OnChanges {
  private readonly postService = inject(PostService);
  private readonly communityTerms = inject(CommunityTermsService);
  private readonly localityService = inject(LocalityService);
  private readonly destroyRef = inject(DestroyRef);

  @Input() user: LoggedUser | null = null;
  @Input() editingPost: SpectrumPost | null = null;
  @Output() close = new EventEmitter<void>();
  @Output() postCreated = new EventEmitter<SpectrumPost>();
  @Output() postUpdated = new EventEmitter<SpectrumPost>();

  readonly categories: Array<{ value: OccurrenceCategory; label: string }> = [
    { value: 'INFRAESTRUTURA', label: 'Infraestrutura' },
    { value: 'ILUMINACAO_PUBLICA', label: 'Iluminação pública' },
    { value: 'TRANSITO', label: 'Trânsito' },
    { value: 'LIMPEZA_URBANA', label: 'Limpeza urbana' },
    { value: 'SEGURANCA', label: 'Segurança' },
    { value: 'MEIO_AMBIENTE', label: 'Meio ambiente' },
    { value: 'ACESSIBILIDADE', label: 'Acessibilidade' },
    { value: 'OUTROS', label: 'Outros' },
  ];
  readonly importanceOptions: Array<{ value: OccurrenceImportance; label: string }> = [
    { value: 'BAIXA', label: 'Baixa' },
    { value: 'MEDIA', label: 'Média' },
    { value: 'ALTA', label: 'Alta' },
  ];

  readonly importanceGuidance = IMPORTANCE_GUIDANCE;
  selectedAgencyId = '';
  readonly availableAgencies = signal<OccurrenceAgencyOption[]>([]);
  readonly agenciesLoading = signal(false);
  readonly agenciesError = signal('');
  private readonly agencyLocation = new Subject<{ stateCode: string; cityName: string } | null>();

  readonly nearbyOccurrences = signal<NearbyOccurrence[]>([]);
  readonly expandedOccurrenceId = signal<string | null>(null);
  readonly nearbySummary = signal<{ status: string; description: string } | { error: true } | null>(null);
  private readonly nearbySelection = new Subject<string | null>();
  private readonly nearbyCriteria = new Subject<NearbyOccurrenceCriteria | null>();

  constructor() {
    this.nearbySelection.pipe(
      switchMap(id => id
        ? defer(() => this.postService.getOccurrence(id, this.user)).pipe(
          map(post => ({
            status: this.postService.getStatusLabel(post.status),
            description: post.content?.trim() ?? '',
          })),
          catchError(() => of({ error: true } as const)),
        )
        : of(null)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(summary => this.nearbySummary.set(summary));

    this.nearbyCriteria.pipe(
      switchMap(criteria => criteria
        ? timer(350).pipe(
          switchMap(() => this.postService.findNearbyOccurrences(criteria)),
          catchError(() => of([])),
        )
        : of([])),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(results => this.nearbyOccurrences.set(results));

    this.agencyLocation.pipe(
      switchMap(location => {
        this.agenciesError.set('');
        if (!location) { this.agenciesLoading.set(false); return of([]); }
        this.agenciesLoading.set(true);
        return this.postService.getAgenciesForLocation(location.stateCode, location.cityName).pipe(
          catchError(() => {
            this.agenciesError.set('Não foi possível consultar os órgãos desta cidade. Tente novamente ou publique sem vincular um órgão.');
            return of([]);
          }), finalize(() => this.agenciesLoading.set(false)),
        );
      }), takeUntilDestroyed(this.destroyRef),
    ).subscribe(agencies => this.availableAgencies.set(agencies));
  }

  toggleNearbySummary(id: string): void {
    this.selectNearbyOccurrence(this.expandedOccurrenceId() === id ? null : id);
  }

  private selectNearbyOccurrence(id: string | null): void {
    this.expandedOccurrenceId.set(id);
    this.nearbySummary.set(null);
    this.nearbySelection.next(id);
  }

  refreshNearbyOccurrences(): void {
    this.selectNearbyOccurrence(null);
    const state = this.selectedState;
    const city = this.selectedCity;
    const address = this.address.trim();
    this.nearbyOccurrences.set([]);
    this.nearbyCriteria.next(!this.isEditing && state && city && address && this.selectedCategory ? {
      stateCode: state.sigla,
      cityId: String(city.id),
      category: this.selectedCategory,
      address,
      neighborhood: this.neighborhood.trim() || undefined,
    } : null);
  }

  get selectedAgency(): OccurrenceAgencyOption | undefined {
    return this.availableAgencies().find(agency => agency.id === this.selectedAgencyId);
  }

  loadAvailableAgencies(): void {
    this.selectedAgencyId = '';
    this.availableAgencies.set([]);
    this.agencyLocation.next(this.selectedState && this.selectedCity ? {
      stateCode: this.selectedState.sigla, cityName: this.selectedCity.nome,
    } : null);
  }
  address = '';
  neighborhood = '';
  problemTitle = '';
  newPostContent = '';
  selectedCategory: OccurrenceCategory | '' = '';
  selectedImportance: OccurrenceImportance = 'MEDIA';
  selectedStateId = '';
  selectedCityId = '';
  states = signal<BrazilState[]>([]);
  readonly stateOptions = computed(() => this.states().map(({ id, nome, sigla }) => ({
    value: String(id),
    label: `${nome} - ${sigla}`,
  })));
  readonly cityOptions = computed(() => this.cities().map(({ id, nome }) => ({
    value: String(id),
    label: nome,
  })));
  cities = signal<BrazilCity[]>([]);
  isLoadingStates = signal(false);
  isLoadingCities = signal(false);
  locationErrorMessage = '';
  selectedEvidences: SelectedEvidence[] = [];
  errorMessage = '';
  isPublishing = signal(false);

  get displayName(): string {
    return this.user?.name || 'Usuario Spectrum';
  }

  get nickname(): string {
    return this.user?.nickname || 'spectrum';
  }

  get userInitial(): string {
    return this.displayName.charAt(0).toUpperCase();
  }

  get locationLabel(): string {
    const state = this.selectedState;
    const city = this.selectedCity;
    return state && city
      ? `${city.nome} - ${state.sigla}`
      : 'Selecione a localização';
  }

  get isEditing(): boolean {
    return Boolean(this.editingPost);
  }

  get modalTitle(): string {
    return this.isEditing ? 'Editar ocorrência' : 'Criar ocorrência';
  }

  get submitLabel(): string {
    return this.isEditing ? 'Salvar alterações' : 'Publicar ocorrência';
  }

  get canSubmit(): boolean {
    return Boolean(
      this.newPostContent.trim() &&
        this.problemTitle.trim() &&
        this.address.trim() &&
        this.selectedCategory &&
        this.selectedImportance &&
        this.selectedState &&
        this.selectedCity &&
        this.user?._id &&
        !this.isPublishing(),
    );
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['editingPost']) {
      this.applyEditingPost();
    }

    if (changes['user']) {
      this.loadStates();
    }
  }

  @HostListener('document:keydown.escape')
  closeOnEscape(): void {
    this.closeModal();
  }

  closeModal(): void {
    this.close.emit();
  }

  removeLocation(): void {
    this.selectedStateId = '';
    this.selectedCityId = '';
    this.cities.set([]);
    this.locationErrorMessage = '';
    this.loadAvailableAgencies();
    this.refreshNearbyOccurrences();
  }

  onStateChanged(): void {
    this.selectedCityId = '';
    this.cities.set([]);
    this.locationErrorMessage = '';

    this.loadAvailableAgencies();
    this.refreshNearbyOccurrences();
    if (this.selectedStateId) {
      this.loadCities(this.selectedStateId);
    }
  }

  onCityChanged(): void {
    this.locationErrorMessage = '';
    this.loadAvailableAgencies();
    this.refreshNearbyOccurrences();
  }

  retryLocationLoad(): void {
    if (!this.states().length) {
      this.loadStates();
      return;
    }
    if (this.selectedStateId) {
      this.loadCities(this.selectedStateId);
    }
  }

  async selectAttachments(event: Event, type: SelectedEvidence['type']): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length || !(await this.communityTerms.requireAcceptance('attach')) || this.destroyRef.destroyed) return;

    for (const file of files) {
      if (this.selectedEvidences.length >= 4) {
        this.errorMessage = 'Você pode adicionar até quatro evidências.';
        break;
      }
      if (file.size > 25 * 1024 * 1024) {
        this.errorMessage = `${file.name} excede o limite de 25 MB.`;
        continue;
      }
      this.selectedEvidences.push({ file, type });
      this.errorMessage = '';
    }
  }

  removeAttachment(index: number): void {
    this.selectedEvidences.splice(index, 1);
  }

  publishPost(): void {
    if (this.isPublishing()) return;
    if (requiresContentReview(this.problemTitle, this.newPostContent)) {
      this.errorMessage = CONTENT_REVIEW_MESSAGE;
      return;
    }
    const validationMessage = this.validateForm();
    if (validationMessage) {
      this.errorMessage = validationMessage;
      return;
    }

    if (this.editingPost) {
      this.updateExistingOccurrence();
      return;
    }

    const user = this.user!;
    const state = this.selectedState!;
    const city = this.selectedCity!;
    const title = this.problemTitle.trim();
    const content = this.newPostContent.trim();

    this.errorMessage = '';
    this.isPublishing.set(true);
    this.uploadEvidenceFiles()
      .pipe(
        switchMap((evidences) =>
          this.postService.createOccurrence(
            {
              agencyId: this.selectedAgencyId || undefined,
              text: content,
              title,
              description: content,
              category: this.selectedCategory as OccurrenceCategory,
              importance: this.selectedImportance,
              location: {
                label: `${city.nome} - ${state.sigla}`,
                city: city.nome,
                state: state.sigla,
                stateCode: state.sigla,
                stateName: state.nome,
                cityId: String(city.id),
                cityName: city.nome,
                address: this.address.trim(),
                neighborhoodName: this.neighborhood.trim() || undefined,
              },
              evidences,
              createdBy: user._id,
              cityId: String(city.id),
            },
            user,
          ),
        ),
        finalize(() => this.isPublishing.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (post) => {
          this.postCreated.emit(post);
          this.closeModal();
        },
        error: (error: unknown) => {
          this.errorMessage = this.getErrorMessage(error);
        },
      });
  }

  private validateForm(): string {
    if (this.selectedAgencyId && !this.selectedAgency) return 'Selecione um órgão da cidade escolhida ou publique sem vincular.';
    if (!this.problemTitle.trim()) return 'Informe um título curto para o problema.';
    if (!this.newPostContent.trim()) return 'Explique o problema com mais detalhes.';
    if (!this.selectedCategory) return 'Selecione a categoria da ocorrência.';
    if (!this.selectedImportance) return 'Selecione o nível de importância.';
    if (!this.address.trim()) return 'Informe o endereço ou um ponto de referência para localizar o problema.';
    if (!this.selectedState) return 'Selecione o estado da ocorrência.';
    if (!this.selectedCity) return 'Selecione a cidade da ocorrência.';
    if (!this.user?._id) return 'Entre novamente na sua conta para publicar a ocorrência.';
    return '';
  }

  private uploadEvidenceFiles() {
    if (!this.selectedEvidences.length) {
      return of([] as CreateOccurrenceEvidencePayload[]);
    }

    return forkJoin(
      this.selectedEvidences.map(({ file }) =>
        this.postService.uploadEvidence(file).pipe(
          map((upload) => ({ type: upload.type, url: upload.url, description: file.name })),
        ),
      ),
    );
  }

  private updateExistingOccurrence(): void {
    const content = this.newPostContent.trim();
    const title = this.problemTitle.trim();
    const payload = {
      title,
      content,
      authorCity: this.locationLabel,
      mediaType: this.editingPost?.mediaType ?? ('text' as const),
      tags: this.editingPost?.tags ?? [],
      category: this.selectedCategory as OccurrenceCategory,
      importance: this.selectedImportance,
      location: {
        ...this.editingPost?.location,
        label: this.locationLabel,
        city: this.selectedCity!.nome,
        cityName: this.selectedCity!.nome,
        cityId: String(this.selectedCity!.id),
        state: this.selectedState!.sigla,
        stateCode: this.selectedState!.sigla,
        stateName: this.selectedState!.nome,
        address: this.address.trim(),
        neighborhoodName: this.neighborhood.trim() || undefined,
      },
    };

    this.isPublishing.set(true);
    this.uploadEvidenceFiles()
      .pipe(
        switchMap(evidences => this.postService.updateOccurrence(this.editingPost!, payload, this.user, evidences)),
        finalize(() => this.isPublishing.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (post) => {
          this.postUpdated.emit(post);
          this.closeModal();
        },
        error: (error: unknown) => {
          this.errorMessage = this.getErrorMessage(error);
        },
      });
  }

  private applyEditingPost(): void {
    this.loadAvailableAgencies();
    this.problemTitle = this.editingPost?.title ?? '';
    this.newPostContent = this.editingPost?.content ?? '';
    this.selectedCategory = this.editingPost?.category ?? '';
    this.address = this.editingPost?.location?.address ?? '';
    this.neighborhood = this.editingPost?.location?.neighborhoodName ?? '';
    this.selectedImportance = this.editingPost?.importance === 'CRITICA' ? 'ALTA' : this.editingPost?.importance ?? 'MEDIA';
    this.selectedStateId = '';
    this.selectedCityId = '';
    this.selectedEvidences = [];
    this.errorMessage = '';
    this.refreshNearbyOccurrences();
  }

  get selectedState(): BrazilState | undefined {
    return this.states().find((state) => String(state.id) === this.selectedStateId);
  }

  get selectedCity(): BrazilCity | undefined {
    return this.cities().find((city) => String(city.id) === this.selectedCityId);
  }

  private loadStates(): void {
    if (this.states().length || this.isLoadingStates()) return;

    this.isLoadingStates.set(true);
    this.locationErrorMessage = '';
    this.localityService
      .findStates()
      .pipe(
        finalize(() => this.isLoadingStates.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (states) => this.states.set(states),
        error: () => {
          this.locationErrorMessage =
            'Não foi possível carregar os estados. Tente novamente.';
        },
      });
  }

  private loadCities(stateId: string): void {
    this.isLoadingCities.set(true);
    this.locationErrorMessage = '';
    this.localityService
      .findCitiesByState(stateId)
      .pipe(
        finalize(() => this.isLoadingCities.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (cities) => this.cities.set(cities),
        error: () => {
          this.locationErrorMessage =
            'Não foi possível carregar as cidades. Tente novamente.';
        },
      });
  }

  private getErrorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      const apiMessage = error.error?.message;
      if (Array.isArray(apiMessage)) return apiMessage.join(' ');
      if (typeof apiMessage === 'string') return apiMessage;
    }
    return error instanceof Error
      ? error.message
      : 'Não foi possível publicar a ocorrência. Tente novamente.';
  }

  private getPostTitle(content: string): string {
    return content.length > 72 ? `${content.slice(0, 69)}...` : content;
  }
}
