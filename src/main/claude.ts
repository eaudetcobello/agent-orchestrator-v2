import { query } from '@anthropic-ai/claude-agent-sdk';
import { runBacklogProjectCmd } from './backlog';
import { saveResearch } from './db';

export type ResearchResult = {
  plan: string;
  sessionId: string;
};

export async function researchTask(
  projectPath: string,
  taskId: string,
  onMessage: (msg: unknown) => void,
  abortController: AbortController,
): Promise<ResearchResult> {
  const { stdout: task } = await runBacklogProjectCmd(
    projectPath,
    'task',
    'view',
    taskId,
    '--plain',
  );

  const model = 'claude-haiku-5-5';

  for await (const msg of query({
    prompt: `Research the codebase and write an implementation plan for this task. Do not write code. Reply with only the plan in Markdown.\n\n${task}`,
    options: {
      model,
      cwd: projectPath,
      allowedTools: ['Read', 'Glob', 'Grep'],
      permissionMode: 'dontAsk',
      settingSources: ['project'],
      abortController,
    },
  })) {
    // Intermediate message, agent's thoughts.
    onMessage(msg);

    // Final message, with the plan.
    if (msg.type === 'result' && msg.subtype === 'success') {
      await runBacklogProjectCmd(projectPath, 'task', 'edit', taskId, '--plan', msg.result);
      saveResearch(taskId, msg.session_id, model);
      return { plan: msg.result, sessionId: msg.session_id };
    }
  }

  throw new Error('Agent ended without a plan.');
}
