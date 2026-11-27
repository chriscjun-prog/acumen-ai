import type { AgentTool } from "@earendil-works/pi-agent-core";
import { randomUUID } from "node:crypto";
import { createPluginProblemParameters, newPluginProblemSnapshot, validatePluginProblemInput, readPluginProblemSnapshot,
  type NativePluginProblemDefinition } from "../core/plugin-problems.ts";
import { resolveTargetId } from "../core/chains.ts";
import { admitPracticeProblem, type PracticeGate, type PracticeToolContext } from "./tools/practice.ts";
import { healEncodedArguments } from "./tools/heal.ts";
import { readPracticeCardFlip } from "../core/practice-cards.ts";
import { invalidInputResult, problemResult } from "./tool-execute.ts";

export interface NativePluginProblemContribution {
  pluginId: string;
  definition: NativePluginProblemDefinition;
  signal: AbortSignal;
  requireActive(): void;
}
export function pluginProblemTools(contributions: readonly NativePluginProblemContribution[], chatId: string,
  gate: PracticeGate, graphNodes?: PracticeToolContext["graphNodes"]): AgentTool<any>[] {
  return contributions.map(contribution => {
    const { definition, pluginId } = contribution;
    const parameters = createPluginProblemParameters(definition);
    return {
      name: definition.tool.toolName, label: definition.label, description: definition.tool.description,
      parameters, executionMode: "sequential" as const,
      prepareArguments(args: unknown) {
        contribution.requireActive();
        const healed = healEncodedArguments(args, parameters) as Record<string, unknown>;
        if (!graphNodes || !Array.isArray(healed.target)) return healed;
        const nodes = graphNodes();
        return { ...healed, target: healed.target.map(target => typeof target === "string" ? resolveTargetId(target, nodes) ?? target : target) };
      },
      async execute(_toolCallId: string, input: unknown, signal?: AbortSignal) {
        contribution.requireActive();
        if (signal?.aborted || contribution.signal.aborted) throw new Error("Operation aborted");
        const accepted = validatePluginProblemInput(definition, { chatId, input });
        if (!accepted.ok) return invalidInputResult(definition.tool.toolName, accepted.problems);
        const pluginProblem = newPluginProblemSnapshot(pluginId, definition, accepted.value, randomUUID());
        contribution.requireActive();
        const refused = admitPracticeProblem(gate, accepted.value, graphNodes, definition.tool.toolName);
        return refused ?? { ...problemResult(), details: { pluginProblem } };
      },
    };
  });
}
/** Practice ACKs persist; a successful host snapshot also stops mixed tool batches. */
export function isPluginProblemPoseAcknowledgment(value: unknown): boolean {
  const result = value as { isError?: boolean; details?: { pluginProblem?: unknown } } | undefined;
  return !!result && !result.isError && !!readPluginProblemSnapshot(result.details?.pluginProblem);
}
/** A card's flip ends its grading turn: the learner answers again or moves on. */
export function isCardFlip(value: unknown): boolean {
  const result = value as { isError?: boolean; details?: { cardFlip?: unknown } } | undefined;
  return !!result && !result.isError && !!readPracticeCardFlip(result.details?.cardFlip);
}
