import type { LoggedUser } from '../user/user.service';
import type { OccurrenceStatus } from './post.service';

export type OccurrenceStage = 'Aberta' | 'Em andamento' | 'Fechada';

// Preserve the API statuses while presenting three understandable stages.
export function occurrenceStage(status: OccurrenceStatus): OccurrenceStage {
  if (status === 'RESOLVIDA') return 'Fechada';
  if (['ENCAMINHADA', 'EM_ANALISE', 'RESOLUCAO_INFORMADA', 'RESOLUCAO_EM_ANALISE', 'CONTESTADA', 'EM_ANALISE_DE_COMPETENCIA', 'FALHA_NO_ENCAMINHAMENTO', 'RESPOSTA_EM_APURACAO', 'EM_RESOLUCAO', 'REJEITADA'].includes(status)) {
    return 'Em andamento';
  }
  return 'Aberta';
}

export const OCCURRENCE_STATUS_DETAILS: Record<OccurrenceStatus, string> = {
  AGUARDANDO_ENCAMINHAMENTO: 'Aguardando encaminhamento',
  EM_ANALISE_DE_COMPETENCIA: 'Em análise de competência',
  FALHA_NO_ENCAMINHAMENTO: 'Falha no encaminhamento',
  RESPOSTA_EM_APURACAO: 'Resposta em apuração',
  EM_RESOLUCAO: 'Ocorrência em resolução',
  REJEITADA: 'Ocorrência rejeitada',
  ABERTA: 'Aguardando acompanhamento',
  ENCAMINHADA: 'Encaminhada',
  EM_ANALISE: 'Análise iniciada pelo órgão responsável',
  RESOLUCAO_EM_ANALISE: 'Resolução em análise',
  RESOLUCAO_INFORMADA: 'Solução informada; aguardando verificação',
  RESOLVIDA: 'Ocorrência resolvida',
  CONTESTADA: 'Solução contestada; aguardando reabertura',
  REABERTA: 'Reaberta para um novo acompanhamento',
  SEM_ORGAO_IDENTIFICADO: 'Aguardando identificação do órgão responsável',
};

export const IMPORTANCE_GUIDANCE = {
  BAIXA: 'Impacto limitado, sem impedir o uso do espaço.',
  MEDIA: 'Prejudica a circulação ou o uso do local, mas existe alternativa.',
  ALTA: 'Risco à segurança ou impedimento de acesso essencial. Descreva o impacto observado.',
  CRITICA: 'Risco à segurança ou impedimento de acesso essencial. Descreva o impacto observado.',
};

export function representsOccurrenceAgency(user: LoggedUser | null | undefined, agencyId?: string): boolean {
  return !!agencyId && (
    (user?.accountType === 'PUBLIC_AGENCY' && user._id === agencyId) ||
    (user?.occurrenceRole === 'RESPONSIBLE_AGENCY' && user.occurrenceAgencyId === agencyId)
  );
}

export function canProposeAgencyResolution(
  user: LoggedUser | null | undefined,
  post: { responsibleAgency?: { id?: string } | null; status: string; createdAt: string },
): boolean {
  return representsOccurrenceAgency(user, post.responsibleAgency?.id) &&
    Date.now() >= new Date(post.createdAt).getTime() + 15 * 60_000 &&
    !['RESOLVIDA', 'CONTESTADA', 'RESOLUCAO_EM_ANALISE'].includes(post.status);
}

// Presentation labels only: API codes and workflow rules remain unchanged.
const OCCURRENCE_EVENT_LABELS: Record<string, string> = {
      ANALISE_DE_COMPETENCIA_INICIADA: 'Análise de competência iniciada',
      MODERACAO_NECESSARIA: 'Análise da moderação necessária',
      OCORRENCIA_REENVIADA: 'Ocorrência reenviada',
      RESPOSTA_CLASSIFICADA: 'Resposta analisada pela moderação',
      OCORRENCIA_CRIADA: 'Ocorrência criada',
      OCCURRENCE_UPDATED: 'Ocorrência atualizada',
      COMMENT_ADDED: 'Comentário adicionado',
      COMMENT_EDITED: 'Comentário editado',
      COMMENT_REMOVED: 'Comentário removido',
      EVIDENCIA_ADICIONADA: 'Nova evidência',
      EVIDENCIA_ACEITA: 'Evidência aceita',
      EVIDENCIA_REJEITADA: 'Evidência rejeitada',
      OCORRENCIA_CONFIRMADA: 'Também identificado',
      ORGAO_RESPONSAVEL_IDENTIFICADO: 'Órgão responsável identificado',
      ORGAO_RESPONSAVEL_SUGERIDO: 'Órgão responsável sugerido',
      AGENCY_NOT_IDENTIFIED: 'Órgão não identificado',
      OCORRENCIA_ENCAMINHADA: 'Ocorrência encaminhada',
      ENCAMINHAMENTO_FALHOU: 'Encaminhamento falhou',
      FORWARDING_RESPONSE_REGISTERED: 'Resposta do órgão registrada',
      PROTOCOL_REGISTERED: 'Protocolo recebido',
      ANALISE_INICIADA: 'Análise iniciada',
      RESOLUCAO_INFORMADA: 'Resolução informada',
      OCORRENCIA_RESOLVIDA: 'Ocorrência resolvida',
      RESOLUCAO_CONTESTADA: 'Resolução contestada',
      OCORRENCIA_REABERTA: 'Ocorrência reaberta',
      MODERATION_APPLIED: 'Moderação registrada',
  RESOLUCAO_VOTADA: 'Voto na resolução registrado',
  OCORRENCIA_EM_ANALISE: 'Ocorrência em análise',
};

const OCCURRENCE_EVENT_ALIASES: Record<string, string> = {
  OCCURRENCE_CREATED: 'OCORRENCIA_CRIADA',
  OCORRENCIA_ATUALIZADA: 'OCCURRENCE_UPDATED',
  EVIDENCE_ADDED: 'EVIDENCIA_ADICIONADA',
  OCCURRENCE_CONFIRMED: 'OCORRENCIA_CONFIRMADA',
  AGENCY_IDENTIFIED: 'ORGAO_RESPONSAVEL_IDENTIFICADO',
  FORWARDING_REGISTERED: 'OCORRENCIA_ENCAMINHADA',
  FORWARDING_FAILED: 'ENCAMINHAMENTO_FALHOU',
  ANALYSIS_STARTED: 'ANALISE_INICIADA',
  RESOLUTION_INFORMED: 'RESOLUCAO_INFORMADA',
  RESOLUTION_CONFIRMED: 'OCORRENCIA_RESOLVIDA',
  RESOLUTION_CONTESTED: 'RESOLUCAO_CONTESTADA',
  OCCURRENCE_REOPENED: 'OCORRENCIA_REABERTA',
};

export function occurrenceStatusLabel(status?: string | null): string {
  const code = status?.trim().toUpperCase() ?? '';
  if (code === 'OCORRENCIA_EM_ANALISE') return 'Ocorrência em análise';
  return OCCURRENCE_STATUS_DETAILS[code as OccurrenceStatus] ?? 'Situação não informada';
}

export function occurrenceEventLabel(eventType?: string | null): string {
  const code = eventType?.trim().toUpperCase() ?? '';
  return OCCURRENCE_EVENT_LABELS[OCCURRENCE_EVENT_ALIASES[code] ?? code] ??
    OCCURRENCE_STATUS_DETAILS[code as OccurrenceStatus] ?? 'Ocorrência atualizada';
}
