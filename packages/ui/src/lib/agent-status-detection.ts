/**
 * Agent Status Detection Module
 * 
 * Provides intelligent detection of when an agent is still "working" even after
 * streaming has technically completed. This handles cases where:
 * 1. Agent outputs "standby", "processing", "working" messages
 * 2. Agent is in multi-step reasoning mode
 * 3. Ollama models pause between thinking and output phases
 */

import type { MessageRecord } from "../stores/message-v2/types"

// Keywords that indicate the agent is still processing
const WORKING_KEYWORDS = [
    "standby",
    "stand by",
    "processing",
    "please wait",
    "working on",
    "analyzing",
    "thinking",
    "computing",
    "calculating",
    "evaluating",
    "generating",
    "preparing",
    "loading",
    "fetching",
    "retrieving",
    "in progress",
    "one moment",
    "hold on",
    "just a sec",
    "give me a moment",
    "let me",
    "i'll",
    "i will",
    "checking",
    "scanning",
    "searching",
    "looking",
    "finding"
] as const

// Keywords that indicate the agent has finished
const COMPLETION_KEYWORDS = [
    "here is",
    "here's",
    "here are",
    "done",
    "complete",
    "finished",
    "result",
    "solution",
    "answer",
    "output",
    "summary",
    "conclusion",
    "final",
    "successfully",
    "implemented",
    "fixed",
    "resolved",
    "created",
    "updated"
] as const

// Patterns that strongly indicate agent is still working
const WORKING_PATTERNS = [
    /stand\s*by/i,
    /processing\s*(complete\s*)?data/i,
    /please\s+wait/i,
    /working\s+on/i,
    /analyzing/i,
    /\bwait\b/i,
    /\bone\s+moment\b/i,
    /\bhold\s+on\b/i,
    /\.\.\.\s*$/,  // Ends with ellipsis
    /…\s*$/,      // Ends with unicode ellipsis
] as const

/**
 * Extracts text content from a message's parts
 */
function extractMessageText(message: MessageRecord): string {
    const textParts: string[] = []

    for (const partId of message.partIds) {
        const part = message.parts[partId]
        if (part?.data) {
            const data = part.data as Record<string, unknown>
            if (data.type === "text" && typeof data.text === "string") {
                textParts.push(data.text)
            }
        }
    }

    return textParts.join("\n")
}

/**
 * Gets the last N characters of a message for keyword detection
 */
function getRecentContent(message: MessageRecord, charLimit = 500): string {
    const fullText = extractMessageText(message)
    if (fullText.length <= charLimit) {
        return fullText.toLowerCase()
    }
    return fullText.slice(-charLimit).toLowerCase()
}

/**
 * Checks if the message content indicates the agent is still working
 */
export function detectAgentWorkingState(message: MessageRecord | null | undefined): {
    isWorking: boolean
    reason?: string
    confidence: "high" | "medium" | "low"
} {
    if (!message) {
        return { isWorking: false, confidence: "high" }
    }

    // If message status is streaming or sending, definitely working
    if (message.status === "streaming" || message.status === "sending") {
        return { isWorking: true, reason: "Active streaming", confidence: "high" }
    }

    // Get recent content to analyze
    const recentContent = getRecentContent(message)

    if (!recentContent) {
        return { isWorking: false, confidence: "high" }
    }

    // Check for working patterns with high confidence
    for (const pattern of WORKING_PATTERNS) {
        if (pattern.test(recentContent)) {
            return {
                isWorking: true,
                reason: `Pattern match: ${pattern.source}`,
                confidence: "high"
            }
        }
    }

    // Check if recent content ends with working keywords
    const lastLine = recentContent.split("\n").pop()?.trim() || ""

    for (const keyword of WORKING_KEYWORDS) {
        if (lastLine.includes(keyword)) {
            // Check if there's also a completion keyword nearby
            const hasCompletionNearby = COMPLETION_KEYWORDS.some(ck =>
                recentContent.slice(-200).includes(ck)
            )

            if (!hasCompletionNearby) {
                return {
                    isWorking: true,
                    reason: `Working keyword: "${keyword}"`,
                    confidence: "medium"
                }
            }
        }
    }

    // Check message age - if very recent and short, might still be working
    const now = Date.now()
    const messageAge = now - message.updatedAt
    const contentLength = extractMessageText(message).length

    // If message was updated very recently (< 2s) and content is short
    if (messageAge < 2000 && contentLength < 100) {
        return {
            isWorking: true,
            reason: "Recently updated with short content",
            confidence: "low"
        }
    }

    return { isWorking: false, confidence: "high" }
}

/**
 * Check if the last assistant message indicates agent is still conceptually working
 */
export function isAgentConceptuallyThinking(
    messages: MessageRecord[],
    lastAssistantMessage: MessageRecord | null | undefined
): boolean {
    if (!lastAssistantMessage) {
        return false
    }

    // Check if message status indicates active work
    if (lastAssistantMessage.status === "streaming" ||
        lastAssistantMessage.status === "sending") {
        return true
    }

    // Use semantic detection
    const workingState = detectAgentWorkingState(lastAssistantMessage)
    return workingState.isWorking
}

/**
 * Get a user-friendly status message for the current agent state
 */
export function getAgentStatusMessage(
    message: MessageRecord | null | undefined
): string | null {
    if (!message) {
        return null
    }

    const workingState = detectAgentWorkingState(message)

    if (!workingState.isWorking) {
        return null
    }

    if (message.status === "streaming") {
        return "Streaming..."
    }

    if (message.status === "sending") {
        return "Sending..."
    }

    // Based on reason
    if (workingState.reason?.includes("standby") ||
        workingState.reason?.includes("stand by")) {
        return "Agent processing..."
    }

    if (workingState.reason?.includes("processing")) {
        return "Processing..."
    }

    if (workingState.reason?.includes("analyzing")) {
        return "Analyzing..."
    }

    if (workingState.reason?.includes("ellipsis")) {
        return "Thinking..."
    }

    return "Working..."
}
