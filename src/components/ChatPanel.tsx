import {
  type JSX,
  type KeyboardEvent,
  type Ref,
  type SubmitEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useReducer,
  useState,
} from 'react';
import Markdown from 'react-markdown';
import {
  CpuIcon,
  FileDiffIcon,
  FolderLockIcon,
  LoaderCircleIcon,
  SendHorizontalIcon,
  XIcon,
} from 'lucide-react';
import {
  type AskedFolder,
  type ChangesPick,
  type ChangesReference,
  type ChangesSource,
  type ChatMessage,
  type ChatSubject,
  type Conversation,
  type FolderAnswer,
  type Model,
  MODEL_NAMES,
  MODELS,
  sameSubject,
} from '../shared/types';
import { chatReducer, initialChatState } from '../chat';
import { FolderAnswerButtons } from './AskedFolder';
import { errorMessage } from '@/lib/errors';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

/** Lines or all of the changes, picked for the next message of a changes chat, with the label the text box shows. */
export type ChangesAttachment = {
  label: string;
  pick: ChangesPick;
};

/** The message that clears the chat instead of going to the agent. */
const CLEAR_COMMAND = '/clear';

/** How close to the bottom, in pixels, the message column counts as scrolled to the end. */
const STICK_DISTANCE = 48;

type ChatPanelProps = {
  projectId: string;
  subject: ChatSubject;
  /** Receives the text box, so the parent can focus it. */
  inputRef?: Ref<HTMLTextAreaElement>;
  /** The changes every message of a changes chat is about, null while they are not known. */
  changes?: ChangesSource | null;
  /** Sent to the agent with the next message, and shown above the text box until then. */
  attachment?: ChangesAttachment | null;
  /** Called with null once the attachment is sent, or when the user removes it. */
  onAttachmentChange?(attachment: ChangesAttachment | null): void;
};

/** The hint shown in an empty chat and the placeholder of its text box. */
function chatHints(subject: ChatSubject): { empty: string; placeholder: string } {
  switch (subject.kind) {
    case 'plan':
      return {
        empty: `Ask the agent about the plan of ${subject.id}.`,
        placeholder: 'Ask about the plan',
      };
    case 'task':
      return {
        empty: `Ask the agent about task ${subject.id}.`,
        placeholder: 'Ask about the task',
      };
    case 'changes':
      return {
        empty: `Ask the agent about the changes of ${subject.id}. Select lines in the margin of the diff to ask about them.`,
        placeholder: 'Ask about the changes',
      };
    case 'milestone':
      return {
        empty: `Ask the agent about milestone ${subject.id} and its tasks.`,
        placeholder: 'Ask about the milestone',
      };
    case 'project':
      return {
        empty: 'Ask the agent anything about the project. It can edit files and run commands.',
        placeholder: 'Ask or give a command',
      };
  }
}

// The radio value of the default model, since radio values cannot be null.
const DEFAULT_VALUE = 'default';

/** "Sonnet", or "Claude Code default" for no model. */
function modelName(model: Model | null): string {
  return model ? MODEL_NAMES[model] : 'Claude Code default';
}

type ModelMenuProps = {
  conversation: Conversation | null;
  onChange(model: Model | null): void;
};

// The model button of the text box: picks the model of the chat's next messages, or its default.
function ModelMenu({ conversation, onChange }: ModelMenuProps): JSX.Element {
  const model = conversation?.model ?? null;
  const defaultModel = conversation?.defaultModel ?? null;
  const used = model ?? defaultModel;
  const title = `Model: ${modelName(used)}${model === null ? ' (default)' : ''}`;

  function handleValueChange(value: string): void {
    const isModel = (MODELS as readonly string[]).includes(value);
    onChange(isModel ? (value as Model) : null);
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {/* Stays enabled while the agent answers: a change applies to the next message. */}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="self-end text-muted-foreground"
          aria-label={title}
          title={title}
          disabled={conversation === null}
        >
          <CpuIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuLabel>Model of this chat</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={model ?? DEFAULT_VALUE} onValueChange={handleValueChange}>
          <DropdownMenuRadioItem value={DEFAULT_VALUE}>
            Default ({modelName(defaultModel)})
          </DropdownMenuRadioItem>
          {MODELS.map((choice) => (
            <DropdownMenuRadioItem key={choice} value={choice}>
              {MODEL_NAMES[choice]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type MessageBubbleProps = {
  message: ChatMessage;
  /** True for the answer the agent is still writing. */
  thinking: boolean;
  /** What the agent is doing while it writes this answer, null when it is thinking or writing. */
  activity: string | null;
};

// One message of the chat. The agent's answers are markdown; raw HTML in them shows as text.
function MessageBubble({ message, thinking, activity }: MessageBubbleProps): JSX.Element {
  const fromUser = message.role === 'user';

  return (
    <div
      className={cn(
        'max-w-full rounded-lg px-2.5 py-1.5',
        fromUser ? 'self-end bg-muted whitespace-pre-wrap' : 'self-start',
      )}
    >
      {fromUser && message.text}
      {!fromUser && message.text && (
        <div className="prose prose-sm prose-neutral max-w-none">
          <Markdown>{message.text}</Markdown>
        </div>
      )}
      {/* Stays under the text until the answer ends, so a long tool run still shows the agent is at work. */}
      {!fromUser && thinking && (
        <span
          className={cn(
            'flex min-w-0 items-center gap-2 text-muted-foreground',
            message.text && 'mt-1.5',
          )}
        >
          <LoaderCircleIcon className="size-3.5 shrink-0 animate-spin" />
          <span className="truncate">{activity ?? 'Thinking...'}</span>
        </span>
      )}
      {message.error && <p className="text-destructive">{message.error}</p>}
    </div>
  );
}

type AskedFolderCardProps = {
  asked: AskedFolder;
  onAnswer(requestId: string, answer: FolderAnswer): void;
};

// The folder the agent asks for, under its last message: the folder, its reason, and Approve and Deny.
function AskedFolderCard({ asked, onAnswer }: AskedFolderCardProps): JSX.Element {
  return (
    <div className="flex flex-col gap-2 self-start rounded-lg border bg-muted/40 px-3 py-2">
      <p className="flex items-center gap-1.5 font-medium">
        <FolderLockIcon className="size-4 shrink-0 text-primary" />
        The agent asks to use a folder outside the project
      </p>
      <p className="font-mono text-xs break-all">{asked.path}</p>
      <p className="text-muted-foreground">{asked.reason}</p>
      <div className="flex gap-2">
        <FolderAnswerButtons asked={asked} onAnswer={onAnswer} />
      </div>
    </div>
  );
}

// Vertical chat column: the conversation of its subject on top, updated as the agent answers, and a text box at the bottom.
export function ChatPanel({
  projectId,
  subject,
  inputRef,
  changes = null,
  attachment = null,
  onAttachmentChange,
}: ChatPanelProps): JSX.Element {
  const { kind, id } = subject;
  const [state, dispatch] = useReducer(chatReducer, initialChatState);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const { conversation } = state;

  // Counts the events of this chat, so a load that crossed an event is done again.
  const eventCount = useRef(0);
  const [reloads, setReloads] = useState(0);

  // Listens before the first load, so no event sent during the load is missed.
  useEffect(() => {
    return window.electronAPI.onChatEvent((event) => {
      if (event.projectId === projectId && sameSubject(event.subject, { kind, id })) {
        eventCount.current += 1;
        dispatch({ type: 'event', event });
      }
    });
  }, [projectId, kind, id]);

  // Loads the conversation on mount and each time an event could not be applied.
  const needsLoad = conversation === null || state.stale;
  useEffect(() => {
    if (!needsLoad) {
      return;
    }

    let ignore = false;
    const before = eventCount.current;
    window.electronAPI.getChat(projectId, { kind, id }).then(
      (loaded) => {
        if (ignore) {
          return;
        }
        // An event that came during the load may be missing from it, and the panel may have dropped it.
        if (eventCount.current !== before) {
          setReloads((count) => count + 1);
          return;
        }
        setLoadError(null);
        dispatch({ type: 'loaded', conversation: loaded });
      },
      (error: unknown) => {
        if (!ignore) {
          setLoadError(errorMessage(error));
        }
      },
    );

    return () => {
      ignore = true;
    };
  }, [projectId, kind, id, needsLoad, reloads]);

  const disabled = !conversation || conversation.answering || sending;

  // Closing the chat ends a folder request it shows, so the agent does not wait for an answer nobody can give.
  const askedId = useRef<string | null>(null);
  useEffect(() => {
    askedId.current = conversation?.askedFolder?.id ?? null;
  }, [conversation?.askedFolder?.id]);

  useEffect(() => {
    function cancelAsked(): void {
      if (askedId.current !== null) {
        window.electronAPI.cancelFolderRequest(askedId.current).catch(console.error);
      }
    }
    return cancelAsked;
  }, []);

  // The main process sends the event that hides the request before it answers.
  function answerFolder(requestId: string, answer: FolderAnswer): void {
    setSendError(null);
    window.electronAPI.answerFolderRequest(requestId, answer).catch((error: unknown) => {
      setSendError(errorMessage(error));
    });
  }

  /** Sends the text to the agent, or clears the chat for `/clear`. Resolves with the conversation after it. */
  function submitText(text: string): Promise<Conversation> {
    if (text === CLEAR_COMMAND) {
      return window.electronAPI.clearChat(projectId, subject);
    }

    const reference: ChangesReference | null =
      changes === null ? null : { source: changes, pick: attachment?.pick ?? null };
    return window.electronAPI.sendChatMessage(projectId, subject, text, reference);
  }

  async function send(): Promise<void> {
    const text = draft.trim();
    if (disabled || !text) {
      return;
    }

    setSending(true);
    setSendError(null);
    try {
      const sent = await submitText(text);
      setDraft('');
      // A cleared chat keeps the attachment for its first new message.
      if (text !== CLEAR_COMMAND) {
        onAttachmentChange?.(null);
      }
      dispatch({ type: 'loaded', conversation: sent });
    } catch (error) {
      // The typed text stays, so it can be sent again.
      setSendError(errorMessage(error));
    } finally {
      setSending(false);
    }
  }

  async function changeModel(model: Model | null): Promise<void> {
    setSendError(null);
    try {
      const changed = await window.electronAPI.setChatModel(projectId, subject, model);
      dispatch({ type: 'loaded', conversation: changed });
    } catch (error) {
      setSendError(errorMessage(error));
    }
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>): void {
    event.preventDefault();
    void send();
  }

  // Enter sends, Shift+Enter makes a new line.
  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send();
    }
  }

  const messages = conversation?.messages ?? [];
  const lastId = messages.length - 1;
  const hints = chatHints(subject);

  // Follows the newest message while the column is scrolled to its end. Scrolling up stops it.
  const column = useRef<HTMLDivElement>(null);
  const stuckToBottom = useRef(true);

  function scrollToBottom(): void {
    const element = column.current;
    if (element && stuckToBottom.current) {
      element.scrollTop = element.scrollHeight;
    }
  }

  function handleScroll(): void {
    const element = column.current;
    if (element) {
      const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
      stuckToBottom.current = distance <= STICK_DISTANCE;
    }
  }

  useLayoutEffect(scrollToBottom, [messages]);

  // A panel shown again after being hidden, or resized, scrolls back to its end.
  useEffect(() => {
    const element = column.current;
    if (!element) {
      return;
    }
    const observer = new ResizeObserver(scrollToBottom);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="flex h-full flex-col gap-2">
      <div
        ref={column}
        className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto text-sm"
        onScroll={handleScroll}
      >
        {loadError && <p className="text-destructive">Cannot load the chat: {loadError}</p>}
        {conversation && messages.length === 0 && (
          <p className="text-muted-foreground">{hints.empty}</p>
        )}

        {messages.map((message) => (
          <MessageBubble
            key={message.id}
            message={message}
            thinking={Boolean(conversation?.answering) && message.id === lastId}
            activity={conversation?.activity ?? null}
          />
        ))}
        {conversation?.askedFolder && (
          <AskedFolderCard asked={conversation.askedFolder} onAnswer={answerFolder} />
        )}
      </div>

      <form className="flex flex-col gap-2" onSubmit={handleSubmit}>
        {attachment && (
          <div className="flex items-center gap-1.5 rounded-md border bg-muted px-2 py-1 text-xs">
            <FileDiffIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate" title={attachment.label}>
              {attachment.label}
            </span>
            <button
              type="button"
              aria-label="Remove the attached changes"
              title="Remove the attached changes"
              className="shrink-0 rounded text-muted-foreground hover:text-foreground"
              onClick={() => onAttachmentChange?.(null)}
            >
              <XIcon className="size-3.5" />
            </button>
          </div>
        )}
        {/* The model and send buttons sit inside the box, in its bottom right corner. */}
        <div className="flex gap-1.5 rounded-lg border border-input p-1.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
          <textarea
            ref={inputRef}
            aria-label="Message"
            className="min-h-14 min-w-0 flex-1 resize-none bg-transparent px-1 py-0.5 text-sm outline-none placeholder:text-muted-foreground disabled:opacity-50"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={handleKeyDown}
            disabled={disabled}
            placeholder={`${hints.placeholder}, or ${CLEAR_COMMAND} to start over`}
          />
          <ModelMenu conversation={conversation} onChange={(model) => void changeModel(model)} />
          <Button
            type="submit"
            aria-label="Send"
            title="Send"
            size="icon"
            className="self-end"
            disabled={disabled || draft.trim() === ''}
          >
            <SendHorizontalIcon />
          </Button>
        </div>
        {sendError && <p className="text-sm text-destructive">{sendError}</p>}
      </form>
    </div>
  );
}
