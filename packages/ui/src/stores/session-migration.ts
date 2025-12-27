/**
 * Session Migration - Handles importing sessions when switching between SDK and Native modes
 */

import { nativeSessionApi } from "../lib/lite-mode"
import { sessions } from "./session-state"
import { getLogger } from "../lib/logger"
import type { Session } from "../types/session"

const log = getLogger("session-migration")

// Track which workspaces have already been migrated to prevent duplicate migrations
const migratedWorkspaces = new Set<string>()

export interface MigrationResult {
    success: boolean
    imported: number
    skipped: number
    error?: string
}

/**
 * Check if a workspace needs session migration
 */
export function needsMigration(workspaceId: string): boolean {
    return !migratedWorkspaces.has(workspaceId)
}

/**
 * Mark a workspace as migrated
 */
export function markMigrated(workspaceId: string): void {
    migratedWorkspaces.add(workspaceId)
}

/**
 * Get existing SDK sessions for a workspace from the local store
 */
export function getExistingSdkSessions(instanceId: string): Session[] {
    const instanceSessions = sessions().get(instanceId)
    if (!instanceSessions) return []
    return Array.from(instanceSessions.values())
}

/**
 * Migrate sessions from SDK mode to Native mode
 * This should be called when the user switches from an SDK binary to native mode
 */
export async function migrateSessionsToNative(
    workspaceId: string,
    sdkSessions: Array<{
        id: string
        title?: string
        parentId?: string | null
        time?: { created?: number; updated?: number }
        model?: { providerId: string; modelId: string }
        agent?: string
        messages?: Array<{
            id: string
            role: "user" | "assistant" | "system" | "tool"
            content?: string
            timestamp?: number
        }>
    }>
): Promise<MigrationResult> {
    if (sdkSessions.length === 0) {
        log.info({ workspaceId }, "No sessions to migrate")
        markMigrated(workspaceId)
        return { success: true, imported: 0, skipped: 0 }
    }

    try {
        log.info({ workspaceId, count: sdkSessions.length }, "Starting session migration to native mode")

        // Transform to the format expected by the native API
        const sessionsToImport = sdkSessions.map(s => ({
            id: s.id,
            title: s.title,
            parentId: s.parentId,
            createdAt: s.time?.created,
            updatedAt: s.time?.updated,
            model: s.model,
            agent: s.agent,
            messages: s.messages?.map(m => ({
                id: m.id,
                role: m.role,
                content: m.content,
                createdAt: m.timestamp
            }))
        }))

        const result = await nativeSessionApi.importSessions(workspaceId, sessionsToImport)

        log.info({ workspaceId, ...result }, "Session migration completed")
        markMigrated(workspaceId)

        return {
            success: result.success,
            imported: result.imported,
            skipped: result.skipped
        }
    } catch (error) {
        log.error({ workspaceId, error }, "Session migration failed")
        return {
            success: false,
            imported: 0,
            skipped: 0,
            error: error instanceof Error ? error.message : String(error)
        }
    }
}

/**
 * Clear migration status (for testing or when user explicitly wants to re-migrate)
 */
export function clearMigrationStatus(workspaceId: string): void {
    migratedWorkspaces.delete(workspaceId)
}

/**
 * Clear all migration statuses
 */
export function clearAllMigrationStatuses(): void {
    migratedWorkspaces.clear()
}
