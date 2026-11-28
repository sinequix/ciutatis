// Primary civic exports (new canonical names)
export { institutions } from "./institutions.js";
export { institutionLogos } from "./institution_logos.js";
export { institutionMemberships } from "./institution_memberships.js";
export { institutionSecrets } from "./institution_secrets.js";
export { institutionSecretVersions } from "./institution_secret_versions.js";
export { objectives } from "./objectives.js";
export { requests } from "./requests.js";
export { publicRequests } from "./public_requests.js";
export { publicRequestUpdates } from "./public_request_updates.js";
export { requestApprovals } from "./request_approvals.js";
export { requestComments } from "./request_comments.js";
export { requestAttachments } from "./request_attachments.js";
export { requestDocuments } from "./request_documents.js";
export { requestLabels } from "./request_labels.js";
export { requestReadStates } from "./request_read_states.js";
export { requestWorkProducts } from "./request_work_products.js";
export { emailDraftStatus, emailDrafts } from "./drafts.js";
export { projectObjectives } from "./project_objectives.js";
export { pluginInstitutionSettings } from "./plugin_institution_settings.js";

// Backward-compat aliases (old names re-exported from shim files)
export { companies } from "./companies.js";
export { companyLogos } from "./company_logos.js";
export { companyMemberships } from "./company_memberships.js";
export { companySecrets } from "./company_secrets.js";
export { companySecretVersions } from "./company_secret_versions.js";
export { goals } from "./goals.js";
export { issues } from "./issues.js";
export { issueApprovals } from "./issue_approvals.js";
export { issueComments } from "./issue_comments.js";
export { issueAttachments } from "./issue_attachments.js";
export { issueDocuments } from "./issue_documents.js";
export { issueLabels } from "./issue_labels.js";
export { issueReadStates } from "./issue_read_states.js";
export { issueWorkProducts } from "./issue_work_products.js";
export { projectGoals } from "./project_goals.js";
export { pluginCompanySettings } from "./plugin_company_settings.js";

// Unchanged exports
export { authUsers, authSessions, authAccounts, authVerifications } from "./auth.js";
export { instanceSettings } from "./instance_settings.js";
export { tenantInstances } from "./tenant_instances.js";
export { tenantProvisioningJobs } from "./tenant_provisioning_jobs.js";
export { instanceUserRoles } from "./instance_user_roles.js";
export { governments } from "./governments.js";
export { governmentMemberships } from "./government_memberships.js";
export { governmentEntitlements } from "./government_entitlements.js";
export { auditLog } from "./audit_log.js";
export { usageDaily } from "./usage_daily.js";
export { agents } from "./agents.js";
export { principalPermissionGrants } from "./principal_permission_grants.js";
export { invites } from "./invites.js";
export { joinRequests } from "./join_requests.js";
export { budgetPolicies } from "./budget_policies.js";
export { budgetIncidents } from "./budget_incidents.js";
export { agentConfigRevisions } from "./agent_config_revisions.js";
export { agentApiKeys } from "./agent_api_keys.js";
export { agentRuntimeState } from "./agent_runtime_state.js";
export { agentTaskSessions } from "./agent_task_sessions.js";
export { agentWakeupRequests } from "./agent_wakeup_requests.js";
export { projects } from "./projects.js";
export { projectWorkspaces } from "./project_workspaces.js";
export { executionWorkspaces } from "./execution_workspaces.js";
export { environments } from "./environments.js";
export { environmentLeases } from "./environment_leases.js";
export { workspaceOperations } from "./workspace_operations.js";
export { workspaceRuntimeServices } from "./workspace_runtime_services.js";
export { issueReferenceMentions } from "./issue_reference_mentions.js";
export { labels } from "./labels.js";
export { assets } from "./assets.js";
export { documents } from "./documents.js";
export { documentRevisions } from "./document_revisions.js";
export { heartbeatRuns, workspaceRestoreFailureCodesSql } from "./heartbeat_runs.js";
export { heartbeatRunEvents } from "./heartbeat_run_events.js";
export { heartbeatRunWatchdogDecisions } from "./heartbeat_run_watchdog_decisions.js";
export { costEvents } from "./cost_events.js";
export { financeEvents } from "./finance_events.js";
export { approvals } from "./approvals.js";
export { approvalComments } from "./approval_comments.js";
export { activityLog } from "./activity_log.js";
export { plugins } from "./plugins.js";
export { pluginConfig } from "./plugin_config.js";
export { pluginManagedResources } from "./plugin_managed_resources.js";
export { pluginState } from "./plugin_state.js";
export { pluginEntities } from "./plugin_entities.js";
export { pluginDatabaseNamespaces, pluginMigrations } from "./plugin_database.js";
export { pluginJobs, pluginJobRuns } from "./plugin_jobs.js";
export { pluginWebhookDeliveries } from "./plugin_webhooks.js";
export { pluginLogs } from "./plugin_logs.js";
export { issueTreeHolds } from "./issue_tree_holds.js";
export { issueTreeHoldMembers } from "./issue_tree_hold_members.js";

export { cloudUpstreamConnections, cloudUpstreamRuns } from "./cloud_upstreams.js";
export { builtInManagedResources } from "./built_in_managed_resources.js";
export { agentMemberships } from "./agent_memberships.js";
export { projectMemberships } from "./project_memberships.js";
export { environmentCustomImageTemplates } from "./environment_custom_image_templates.js";
export { environmentCustomImageSetupSessions } from "./environment_custom_image_setup_sessions.js";
export { externalObjects } from "./external_objects.js";
export { externalObjectMentions } from "./external_object_mentions.js";
export { issueWatchdogs } from "./issue_watchdogs.js";
export { issuePlanDecompositions } from "./issue_plan_decompositions.js";
export { issueRecoveryActions } from "./issue_recovery_actions.js";
export { pipelines, pipelineStages, pipelineTransitions } from "./pipelines.js";
export { cases, caseHandoffs, caseAccessSources, caseAttachments, caseDocuments, caseEvents, caseIssueLinks, caseLabels } from "./cases.js";
export { pipelineCaseEvents } from "./pipeline_case_events.js";
export { documentAnnotationThreads } from "./document_annotation_threads.js";
export { documentAnnotationComments } from "./document_annotation_comments.js";
export { documentAnnotationAnchorSnapshots } from "./document_annotation_anchor_snapshots.js";
export { companySecretProviderConfigs } from "./company_secret_provider_configs.js";
export { companySecretBindings } from "./company_secret_bindings.js";
export { userSecretDefinitions } from "./user_secret_definitions.js";
export { userSecretDeclarations } from "./user_secret_declarations.js";
export { secretAccessEvents } from "./secret_access_events.js";

export { pipelineCases, pipelineCaseIssueLinks, pipelineCaseBlockers, pipelineDocuments, pipelineCaseDocuments, pipelineAutomationExecutions } from "./pipeline_cases.js";

export { routineDocuments } from "./routine_documents.js";
export { routines } from "./routines.js";
export { issueThreadInteractions } from "./issue_thread_interactions.js";



// Upstream exports added in the 2026-11-28 merge.
// Excludes feedback/telemetry, inbox-dismissals, company-skills product, and the full routines product.
export { chatSlackRegistrations } from "./chat_slack_registrations.js";
export { companyTransferRuns } from "./company_transfer_runs.js";
export { companyOnboardingSeeds } from "./company_onboarding_seeds.js";
export { controllerInstances } from "./controller_instances.js";
export { chatVoiceCallbacks } from "./chat_voice_callbacks.js";
export { companySkillPolicies } from "./company_skill_policies.js";
export { budgetResumeClaims } from "./budget_resume_claims.js";
export { automaticRunBrakes } from "./automatic_run_brakes.js";
export {
  agentSessionGoalActions,
} from "./agent_task_sessions.js";
export { projectAccessMembers } from "./project_access_members.js";
export { documentMemberships } from "./document_memberships.js";
export { executionWorkspaceSnapshots } from "./execution_workspace_snapshots.js";
export {
  executionWorkspaceRestorePoints,
  EXECUTION_WORKSPACE_RESTORE_POINT_STATUSES,
  type ExecutionWorkspaceRestorePointStatus,
} from "./execution_workspace_restore_points.js";
export { executionWorkspaceRuntimeLeases } from "./execution_workspace_runtime_leases.js";
export { sandboxCreationOperations } from "./sandbox_creation_operations.js";
export { adapterAuthSessions, ADAPTER_AUTH_SESSION_ACTIVE_STATES } from "./adapter_auth_sessions.js";
export { responsibilities, responsibilityAreas, responsibilityLinks } from "./responsibilities.js";
export {
  responsibilityStatusReports,
  responsibilityMetrics,
  responsibilityMetricReadings,
} from "./responsibility_reporting.js";
export { folders } from "./folders.js";
export { issueAccessGrants } from "./issue_access_grants.js";
export { issueRecoveryDeferrals, issueRecoveryFullPasses } from "./issue_recovery_full_passes.js";
export { connectionEventDeliveries } from "./connection_event_deliveries.js";
export {
  chatEndpoints,
  chatEndpointResources,
  chatExternalPrincipals,
  chatIdentityLinks,
  chatConversations,
  chatDeliveries,
  chatPublications,
  chatMessageLinks,
  chatActions,
  chatAgentRoutes,
  chatEndpointLeases,
  chatSdkState,
} from "./chat_channels.js";
export { issueCreateIdempotencyKeys } from "./issue_create_idempotency_keys.js";
export { issueQuestionResponseDeliveries } from "./issue_question_response_deliveries.js";
export {
  decisions,
  decisionBundles,
  decisionTargetIssues,
  decisionEffectExecutions,
} from "./decisions.js";
export { userInboxAgentPolicies } from "./user_inbox_agent_policies.js";
export { decisionTrainingExamples } from "./decision_training_examples.js";
export {
  decisionQueues,
  decisionQueueItems,
  decisionTriage,
  decisionTriageEvents,
  decisionRetention,
  decisionArchiveNotificationOutbox,
} from "./decision_queues.js";
export { runnerApiResponseReservations } from "./runner_api_response_reservations.js";
export { summarySlots } from "./summary_slots.js";
export { statusCards, statusCardUpdates } from "./status_cards.js";
export { documentAnnotationCommentReactions } from "./document_annotation_comment_reactions.js";
export { providerTraceRecords } from "./provider_trace_records.js";
export { completionContracts } from "./completion_contracts.js";
export { nativeRunResults } from "./native_run_results.js";
export { nativeRunFinalizations } from "./native_run_finalizations.js";
export { nativeRunnerCheckpoints } from "./native_runner_checkpoints.js";
export { nativeHarnessBackups } from "./native_harness_backups.js";
export { workAssessments } from "./work_assessments.js";
export { statusDecisions } from "./status_decisions.js";
export { statusDecisionEffects } from "./status_decision_effects.js";
export { smokeRuns, smokeRunSteps } from "./smoke_lab.js";
export { managedAgentProfiles } from "./managed_agent_profiles.js";
export { remoteAgentProfiles } from "./remote_agent_profiles.js";
export { companySecretProposals } from "./company_secret_proposals.js";
export {
  toolApplications,
  toolConnections,
  connectionGrants,
  connectionGrantMembers,
  connectionGrantDelegations,
  toolConnectionInstalls,
  toolOauthStates,
  toolCatalogEntries,
  toolProfiles,
  toolProfileEntries,
  toolProfileBindings,
  toolMcpGateways,
  toolMcpGatewayTokens,
  toolPolicies,
  toolRuntimeSlots,
  toolRuntimeMetricCounters,
  toolStdioCommandTemplates,
  toolGatewaySessions,
  connectionTokenIssuances,
  toolInvocations,
  toolMcpAppViews,
  toolMcpSkills,
  toolMcpSkillFiles,
  toolMcpTasks,
  toolMcpElicitations,
  toolActionRequests,
  toolCallEvents,
  toolRateLimitCounters,
  toolGatewayRateLimitCounters,
  toolAccessAuditEvents,
} from "./tool_access.js";
export { runIdentityContexts } from "./run_identity_contexts.js";
export { connectionIntentDeliveries } from "./connection_intent_deliveries.js";
export { resourceLifecycleEvents } from "./resource_lifecycle_events.js";
export { pluginLifecycleAcknowledgments } from "./plugin_lifecycle_acknowledgments.js";
export { pluginLifecycleResourceCursors } from "./plugin_lifecycle_resource_cursors.js";
export { toolActionDeliveries } from "./tool_action_deliveries.js";
export { chatTeamsFileTransfers } from "./chat_teams_file_transfers.js";
export { chatDiscordCommandOwners } from "./chat_discord_command_owners.js";
export { chatTelegramDraftIds } from "./chat_telegram_draft_ids.js";
export { chatVoiceSessions, chatVoiceToolCalls, chatVoiceReplies } from "./chat_voice_sessions.js";
export { chatGitHubConfigurations, chatGitHubRegistrations, chatGitHubReviews } from "./chat_github.js";
export { aiConnectionDefaults } from "./ai_connection_defaults.js";
export { aiProviderDefaults } from "./ai_provider_defaults.js";
export * from "./email.js";
export { announcementDismissals, announcementPublications } from "./announcement_dismissals.js";
export { chatTaskHandoffs, chatCompletionDeliveries } from "./chat_completion_deliveries.js";
export { agentInstructionRevisions, agentInstructionHeads, agentInstructionWorkingCopies } from "./agent_instruction_revisions.js";
export { agentFileRoots, type DurableAgentFileEntry } from "./agent_file_roots.js";
export { browserUseSettings, browserUseSessions, browserUseRuns, browserUseBrowsers } from "./browser_use.js";
export * from "./public_mcp.js";
export * from "./dot_runner.js";
export * from "./grok_bot.js";
export * from "./accounting.js";
export * from "./ai_connection_routing.js";
export { toolConnectionAppSnapshots } from "./tool_connection_app_snapshots.js";
export { toolConnectionAppSyncs } from "./tool_connection_app_syncs.js";
export { agentCommentary } from "./agent_commentary.js";
export { agentIdentityKeys } from "./agent_identity_keys.js";
export { companyWorkloadIdentityKeys, type CompanyWorkloadIdentityKeyStatus } from "./company_workload_identity_keys.js";
export { chatVoiceReports } from "./chat_voice_reports.js";
export { chatVoicePhoneLines, chatVoiceInboundCalls } from "./chat_voice_inbound.js";
export * from "./decision_models.js";
export { userCompanyPreferences } from "./user_company_preferences.js";
export { chatSlackManagerGrants } from "./chat_slack_manager_grants.js";
export { aiSubscriptions, aiSubscriptionPrices, aiSubscriptionConnections } from "./ai_subscriptions.js";
export * from "./muse_runner.js";
export { executionWorkspaceRepositories } from "./execution_workspace_repositories.js";
export { executionWorkspaceRepositoryRoots } from "./execution_workspace_repository_roots.js";
export { executionWorkspaceRepositoryAccess } from "./execution_workspace_repository_access.js";
export * from "./fast_responses.js";
export { companyObservability } from "./company_observability.js";
export * from "./prompt_injection_prevention.js";
export * from "./responsibility_summary_invocations.js";
export { responsibilityDashboardVersions } from "./responsibility_dashboard_versions.js";
export { workflows } from "./workflows.js";
export { userWorkspacePreferences } from "./user_workspace_preferences.js";
export { issueThreadInteractionIdempotencyKeys } from "./issue_thread_interaction_idempotency_keys.js";
export { projectTaskExecutionPolicies, executionAdmissions, executionAdmissionProjectCharges } from "./execution_admissions.js";
export { budgetEvaluationWork } from "./budget_evaluation_work.js";
export { tailscaleConnections } from "./tailscale_connections.js";
export { nativeProviderArtifacts, nativeProviderArtifactReferences } from "./native_provider_artifacts.js";
export { linkPreviews } from "./link_previews.js";
export { toolConnectionContentDeletions } from "./tool_connection_content_deletions.js";
export { issueConnectionContentDeletions } from "./issue_connection_content_deletions.js";
export { storedObjectDeletions } from "./stored_object_deletions.js";
export { googlePendingRevocations } from "./google_pending_revocations.js";
export * from "./plugin_connector_legacy_access.js";
export {
  agentSetupProgress,
  type AgentSetupProgressStatus,
  type AgentSetupProgressItemStatus,
  type AgentSetupProgressItemRecord,
} from "./agent_setup_progress.js";

// Stub exports for upstream compatibility - tables intentionally removed from Ciutatis
// These are minimal table definitions to satisfy upstream type requirements
import { sql } from "drizzle-orm";
import { pgTable, uuid, text, timestamp, jsonb, index, uniqueIndex } from "drizzle-orm/pg-core";
import { institutions } from "./institutions.js";
import { requests } from "./requests.js";
import { requestComments } from "./request_comments.js";
import { heartbeatRuns } from "./heartbeat_runs.js";
import { agents } from "./agents.js";

export const companySkills = pgTable(
  "company_skills",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id").notNull().references(() => institutions.id),
    key: text("key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    companyKeyIdx: index("company_skills_company_key_idx").on(table.companyId, table.key),
  })
);

export const issueRelations = pgTable(
  "issue_relations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id").notNull().references(() => institutions.id),
    issueId: uuid("issue_id").notNull().references(() => requests.id),
    type: text("type").notNull(),
    relatedIssueId: uuid("related_issue_id").notNull().references(() => requests.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    issueIdx: index("issue_relations_issue_idx").on(table.issueId),
    companyIdx: index("issue_relations_company_idx").on(table.companyId),
  })
);


export const issueInboxArchives = pgTable(
  "issue_inbox_archives",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id").notNull().references(() => institutions.id),
    issueId: uuid("issue_id").notNull().references(() => requests.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    issueIdx: index("issue_inbox_archives_issue_idx").on(table.issueId),
    companyIdx: index("issue_inbox_archives_company_idx").on(table.companyId),
  })
);
