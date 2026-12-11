import type { CanUseTool, PermissionResult } from '@anthropic-ai/claude-agent-sdk';
import type { AskAnswer, AskOption, AskQuestion } from '../shared/types';
import type { Asker, AskRequest } from './asks';
import { AskCancelledError, askUser } from './asks';

/** The name of the built-in tool an agent calls to ask the user questions with choices. */
export const QUESTIONS_TOOL = 'AskUserQuestion';

/** Puts a question to the user and resolves with the answer: askUser of the ask layer, or a fake in tests. */
export type PutQuestion = (request: AskRequest, signal: AbortSignal) => Promise<AskAnswer>;

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function optionOf(value: unknown): AskOption {
  const option = (value ?? {}) as Record<string, unknown>;
  return { label: text(option.label), description: text(option.description) };
}

/** The questions of an AskUserQuestion call, or null when its input has none. */
export function questionsOf(input: Record<string, unknown>): AskQuestion[] | null {
  if (!Array.isArray(input.questions) || input.questions.length === 0) {
    return null;
  }

  function questionOf(value: unknown): AskQuestion {
    const question = (value ?? {}) as Record<string, unknown>;
    const options = Array.isArray(question.options) ? question.options.map(optionOf) : [];
    return {
      question: text(question.question),
      header: text(question.header),
      options,
      multiSelect: question.multiSelect === true,
    };
  }
  return input.questions.map(questionOf);
}

/**
 * The canUseTool of an agent. An AskUserQuestion call waits for the user's answer through the
 * ask layer, shown on the run or chat of `asker`, and the agent reads the answers. Every other
 * call that reaches it is denied: the agents of the app never prompt for permissions.
 */
export function questionsPermission(
  projectId: string,
  asker: Asker,
  signal: AbortSignal,
  put: PutQuestion = askUser,
): CanUseTool {
  async function canUseTool(
    toolName: string,
    input: Record<string, unknown>,
    options: { signal: AbortSignal },
  ): Promise<PermissionResult> {
    if (toolName !== QUESTIONS_TOOL) {
      return { behavior: 'deny', message: `${toolName} is not allowed for this agent` };
    }

    const questions = questionsOf(input);
    if (questions === null) {
      return { behavior: 'deny', message: 'Give at least one question' };
    }

    // The SDK aborts its own signal when the tool call ends early, ours ends with the run or the chat answer.
    const either = AbortSignal.any([signal, options.signal]);
    const request: AskRequest = { projectId, asker, body: { kind: 'questions', questions } };

    try {
      const answer = await put(request, either);
      if (answer.kind !== 'questions') {
        throw new Error(`A question got a ${answer.kind} answer`);
      }
      return { behavior: 'allow', updatedInput: { ...input, answers: answer.answers } };
    } catch (error) {
      if (error instanceof AskCancelledError) {
        return {
          behavior: 'deny',
          message: 'The user did not answer. Stop, and say what you needed to know.',
        };
      }
      const message = error instanceof Error ? error.message : String(error);
      return { behavior: 'deny', message: `The question could not reach the user: ${message}` };
    }
  }

  return canUseTool;
}
