import { type SubmitEvent, type JSX, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

// Vertical chat column: message list on top, text box at the bottom. UI only, messages stay local.
export function ChatPanel(): JSX.Element {
  const [messages, setMessages] = useState<string[]>([]);
  const [draft, setDraft] = useState('');

  function handleSubmit(event: SubmitEvent<HTMLFormElement>): void {
    event.preventDefault();

    const text = draft.trim();
    if (!text) {
      return;
    }

    setMessages([...messages, text]);
    setDraft('');
  }

  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex flex-1 flex-col gap-2 overflow-y-auto text-sm">
        {messages.length === 0 && <p className="text-muted-foreground">No messages yet.</p>}

        {messages.map((message, index) => (
          <div key={index} className="self-end rounded-lg bg-muted px-2.5 py-1.5 whitespace-pre-wrap">
            {message}
          </div>
        ))}
      </div>

      <form className="flex gap-2" onSubmit={handleSubmit}>
        <Input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Message..." />
        <Button type="submit">Send</Button>
      </form>
    </div>
  );
}
