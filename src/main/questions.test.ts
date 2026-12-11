import { describe, expect, it } from 'vitest';
import type { AskAnswer } from '../shared/types';
import type { AskRequest } from './asks';
import { AskCancelledError } from './asks';
import { QUESTIONS_TOOL, questionsPermission } from './questions';

const input = {
  questions: [
    {
      question: 'Which library?',
      header: 'Library',
      options: [
        { label: 'date-fns', description: 'Small functions' },
        { label: 'luxon', description: 'Time zones built in' },
      ],
      multiSelect: false,
    },
  ],
};

const callOptions = {
  signal: new AbortController().signal,
  toolUseID: 'tool-1',
  requestId: 'request-1',
};

/** A question to the user that records each request and answers with `answer`, or rejects with it when it is an Error. */
function fakeUser(answer: AskAnswer | Error): {
  requests: AskRequest[];
  put(request: AskRequest): Promise<AskAnswer>;
} {
  const requests: AskRequest[] = [];

  function put(request: AskRequest): Promise<AskAnswer> {
    requests.push(request);
    if (answer instanceof Error) {
      return Promise.reject(answer);
    }
    return Promise.resolve(answer);
  }
  return { requests, put };
}

function permission(user: ReturnType<typeof fakeUser>): ReturnType<typeof questionsPermission> {
  return questionsPermission(
    'project-1',
    { kind: 'run', taskId: 'TASK-1' },
    new AbortController().signal,
    user.put,
  );
}

describe('questionsPermission', () => {
  it('asks the questions on the run and gives the agent the answers', async () => {
    const answers = { 'Which library?': 'luxon' };
    const user = fakeUser({ kind: 'questions', answers });

    const result = await permission(user)(QUESTIONS_TOOL, input, callOptions);

    expect(user.requests[0]).toMatchObject({
      projectId: 'project-1',
      asker: { kind: 'run', taskId: 'TASK-1' },
      body: { kind: 'questions', questions: input.questions },
    });
    expect(result).toEqual({ behavior: 'allow', updatedInput: { ...input, answers } });
  });

  it('tells the agent to stop when the question is cancelled', async () => {
    const user = fakeUser(new AskCancelledError());

    const result = await permission(user)(QUESTIONS_TOOL, input, callOptions);

    expect(result).toMatchObject({ behavior: 'deny', message: expect.stringContaining('Stop') });
  });

  it('denies every other tool without asking the user', async () => {
    const user = fakeUser({ kind: 'questions', answers: {} });

    const result = await permission(user)('Bash', { command: 'rm -rf /' }, callOptions);

    expect(result).toMatchObject({ behavior: 'deny' });
    expect(user.requests).toHaveLength(0);
  });

  it('denies a call without questions without asking the user', async () => {
    const user = fakeUser({ kind: 'questions', answers: {} });

    const result = await permission(user)(QUESTIONS_TOOL, { questions: [] }, callOptions);

    expect(result).toMatchObject({ behavior: 'deny' });
    expect(user.requests).toHaveLength(0);
  });
});
