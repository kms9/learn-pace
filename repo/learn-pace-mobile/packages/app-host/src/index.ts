/**
 * Local Application Host contract.
 *
 * Per decision D3:
 * - M2-A (rapid main flow): sequential persistence without SQLite transaction/CAS locks.
 * - M2-B (hardening): wraps critical commands (e.g. CommitAssessment) in short SQLite
 *   transactions with Revision CAS and submission_id idempotency.
 */

import type { ApplicationCommand, DomainEvent } from "@learn-pace/domain";
import type { AgentRuntime } from "@learn-pace/runtime";

export interface CommandReceipt {
  ok: boolean;
  events: DomainEvent[];
  error?: string;
}

export interface ApplicationHost {
  readonly runtime: AgentRuntime;
  dispatch(command: ApplicationCommand): Promise<CommandReceipt>;
}

export { StudyWorkbench, type StudySnapshot } from "./study-workbench.js";
export { Lf01ChatError, Lf01ChatService, messageQuotes, type ChatSelection, type ChatQuote, type ChatSendOptions,
  type ContinuationAction } from "./lf01-chat.js";
export { publicQuickCheck, quickCheckExcerpt, type PublicQuickCheck } from "./chat-quick-check.js";
export { renderedChatSelections } from "./chat-selection.js";
export { chatTitleFromPrompt } from "./chat-turns.js";
export { MasterySessionError, MasterySessionService, canRegenerateMasteryReply, masteryToolStatusLabel,
  type SubmitAnswerResult, type TopicMaterial } from "./mastery/session-service.js";
export { StaleInteractionError, type Answers, type StudyCard } from "./mastery/study.js";
export { masteryModeLabels, masteryModeNotes, masteryNextLabels, masteryStarters } from "./mastery/copy.js";
export { LearningHomeService, summarizePath, type LearningAttention, type LearningRecord, type LearningRemediation } from "./learning-home.js";
export { ContinuationStaleError, continuationReference, type ContinuationReference, type LearningContinuation } from "./learning-continuation.js";
export { LearnerPreferencesService, backupHasTeachingPreferences, type TeachingPreferences } from "./learner-preferences.js";
export { PersonaError, PersonaService, type PersonaFields, type ResponsePersona } from "./personas.js";
export { defaultLearnerProfile, profileTextFields, type LearnerProfileFields, type LearnerProfilePatch } from "./mastery/learner-profile.js";
export { RecoveryService, type RecoveryReport } from "./recovery.js";
export { RestoreGateError } from "./restore-gate.js";
export { BackupError, maxBackupBytes, type BackupEnvelope, type BackupManifest } from "./backup-format.js";
export { BackupRestoreService, type BackupPreview } from "./backup-restore.js";
export { messageHandoffs, type MasteryHandoff } from "./mastery/nav-tools.js";

export {
  AppBootstrapService, ModelSettingsError, type BootstrapSnapshot,
} from "./app-bootstrap.js";
export { defaultAssistantName, maxAssistantNameLength } from "./assistant-name.js";
export * from "./reminders.js";
export { MistakeReviewService, type Mistake } from "./mistakes.js";
export { KnowledgeCardService, KnowledgeCardError } from "./knowledge-cards.js";
export { SkillService, SkillConflictError, type SkillDetail, type SkillPreview, type SkillSummary } from "./extensions/skills/skill-service.js";
export { SkillPackageError, maxSkillFileBytes } from "./extensions/skills/package-validator.js";
export { maxSkillArchiveBytes } from "./extensions/skills/zip-reader.js";
export type { GithubSkillCandidate } from "./extensions/skills/github-source.js";
export { defaultSkillRegistry, readRegistryLocator, skillRegistries, type SkillRegistry } from "./extensions/skills/registry-origin.js";
export type { RegistrySkill, RegistrySkillPage } from "./extensions/skills/registry-source.js";
export type { SkillCompatibility } from "./extensions/skills/compatibility.js";
export { ExtensionPrepareError } from "./extensions/turn-scope/index.js";
export { messageSkillSelection, messageSkillReceipts, type SkillReceipt } from "./extensions/turn-scope/receipts.js";
export { KnowledgeService, type KnowledgeChoice, type PublicKnowledgeConnection } from "./extensions/knowledge/knowledge-service.js";
export { messageKnowledgeCitations, type KnowledgeCitation } from "./extensions/knowledge/source-ledger.js";
export { messageKnowledgeReceipts, type KnowledgeReceipt } from "./extensions/knowledge/knowledge-tools.js";
export { messageKnowledgeSelection, messageKnowledgeProvenances, messageKnowledgeProvenance } from "./extensions/knowledge/provenance.js";
export { hasKnowledgeValue, type KnowledgeBrowsePage, type KnowledgeLibrary, type KnowledgePage } from "./extensions/knowledge/provider.js";
export { imaSkillName, imaSkillFile } from "./extensions/knowledge/builtin-ima-skill.js";

export { MemoryError, MemoryService, type MemoryPreference } from "./memory/service.js";
export { MemoryRunController, type MemoryRunEvent, type MemoryRunMode, type MemoryModelSelection, type RunOptions } from "./memory/consolidator.js";
export { type MemoryEntity, type MemoryOrigin, type MemoryPendingChange } from "./memory/l1-adapters.js";
export { memoryRefs } from "./memory/chat-tools.js";
export { traceQuery, type MemoryQuery } from "./memory/recall.js";

export * from "./learner-account-profile.js";
export { MemorySuggestionsService } from "./memory/suggestions.js";
