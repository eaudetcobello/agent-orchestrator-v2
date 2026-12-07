import { type SubmitEvent, type JSX, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type ChatPanelProps = {
  taskId: string;
};

// One line in the chat: who said it and what they said.
type ChatMessage = {
  role: 'user' | 'agent';
  text: string;
};

// Vertical chat column: message list on top, text box at the bottom.
export function ChatPanel({ taskId }: ChatPanelProps): JSX.Element {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [thinking, setThinking] = useState(false);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    const text = draft.trim();
    if (!text) {
      return;
    }

    setMessages((current) => [...current, { role: 'user', text }]);
    setDraft('');

    setThinking(true);
    try {
      const result = await window.electronAPI.sendChatMessage(taskId, text);
      if (result === null) {
        return; // Cancelled.
      }
      setMessages((current) => [...current, { role: 'agent', text: result.text }]);
    } catch (error) {
      setMessages((current) => [
        ...current,
        {
          role: 'agent',
          text:
            error instanceof Error
              ? '{DEBUG: Agent Error}: ' + error.message
              : '{DEBUG: Agent Error}: ' + String(error),
        },
      ]);
    } finally {
      setThinking(false);
    }
  }

  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex flex-1 flex-col gap-2 overflow-y-auto text-sm">
        {messages.length === 0 && <p className="text-muted-foreground">No messages yet.</p>}

        {messages.map((message, index) => (
          <div
            key={index}
            className={cn(
              'rounded-lg px-2.5 py-1.5 whitespace-pre-wrap',
              message.role === 'user' ? 'self-end bg-muted' : 'self-start',
            )}
          >
            {message.text}
          </div>
        ))}

        {thinking && <p className="animate-pulse text-muted-foreground">Thinking...</p>}
      </div>

      <form className="flex gap-2" onSubmit={handleSubmit}>
        <Input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Message..."
        />
        <Button type="submit">Send</Button>
      </form>
    </div>
  );
}
