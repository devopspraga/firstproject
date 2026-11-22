import { useMutation } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { Bot, Eraser, LoaderCircle, SendHorizontal, Sparkles, X } from 'lucide-react';
import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { api } from '../../services/api';
import { AssistantMessage, useAssistantStore } from '../../stores/assistant.store';

// Must match the backend ChatDto limits.
const HISTORY_LIMIT = 20;
const MESSAGE_MAX_CHARS = 4000;

const SUGGESTIONS = [
  'What follow-ups are due today?',
  'Which leads have gone quiet for two weeks?',
  'Find a customer by name or company',
  'Draft a short follow-up email to a customer',
];

function newId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Last messages that fit the API limits; long assistant replies are shortened when resent. */
function toRequestHistory(messages: AssistantMessage[]) {
  return messages.slice(-HISTORY_LIMIT).map(({ role, content }) => ({
    role,
    content:
      content.length > MESSAGE_MAX_CHARS
        ? content.slice(0, MESSAGE_MAX_CHARS)
        : content,
  }));
}

function errorText(error: unknown): string {
  if (!isAxiosError(error)) return 'Something went wrong. Please try again.';
  const status = error.response?.status;
  if (!error.response)
    return 'Could not reach the server. Check your connection and try again.';
  if (status === 429)
    return 'Too many messages in a short time. Wait a minute and try again.';
  if (status === 503) return 'The assistant is not configured on the server yet.';
  const message = (error.response.data as { message?: unknown } | undefined)?.message;
  if (typeof message === 'string' && status !== undefined && status < 500)
    return message;
  return 'The assistant is unavailable right now. Please try again shortly.';
}

export function AssistantPanel() {
  const open = useAssistantStore((state) => state.open);
  const messages = useAssistantStore((state) => state.messages);
  const setOpen = useAssistantStore((state) => state.setOpen);
  const addMessage = useAssistantStore((state) => state.addMessage);
  const removeMessage = useAssistantStore((state) => state.removeMessage);
  const reset = useAssistantStore((state) => state.reset);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const send = useMutation({
    mutationFn: async (history: AssistantMessage[]) =>
      (
        await api.post<{ reply: string }>('/chat', {
          messages: toRequestHistory(history),
        })
      ).data.reply,
    onSuccess: (reply) =>
      addMessage({ id: newId(), role: 'assistant', content: reply }),
  });

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setOpen]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, send.isPending, open]);

  if (!open) return null;

  function submit(text: string) {
    const content = text.trim();
    if (!content || send.isPending) return;
    const message: AssistantMessage = { id: newId(), role: 'user', content };
    addMessage(message);
    setDraft('');
    send.mutate([...messages, message], {
      onError: () => {
        // Put the question back so the user can retry or edit it.
        removeMessage(message.id);
        setDraft(content);
      },
    });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submit(draft);
  }

  function onInputKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit(draft);
    }
  }

  function clearConversation() {
    reset();
    send.reset();
    setOpen(true);
  }

  return (
    <div className="drawer-backdrop" onClick={() => setOpen(false)}>
      <aside
        aria-label="CRM assistant"
        aria-modal="true"
        className="detail-drawer assistant-drawer"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
      >
        <div className="drawer-header">
          <div>
            <p className="eyebrow">Read-only · your records only</p>
            <h2>Assistant</h2>
          </div>
          <div className="assistant-header-actions">
            {messages.length > 0 && (
              <button
                aria-label="Clear conversation"
                className="icon-button"
                disabled={send.isPending}
                onClick={clearConversation}
                title="Clear conversation"
              >
                <Eraser size={17} aria-hidden="true" />
              </button>
            )}
            <button
              aria-label="Close assistant"
              className="icon-button"
              onClick={() => setOpen(false)}
              title="Close"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div aria-live="polite" className="drawer-content assistant-messages">
          {messages.length === 0 && !send.isPending ? (
            <div className="empty-state assistant-empty">
              <Sparkles size={26} aria-hidden="true" />
              <strong>Ask about your customers, leads, calls, and tasks</strong>
              <span>
                The assistant looks up records you can see and can draft messages. It
                can&apos;t change anything.
              </span>
              <div className="assistant-suggestions">
                {SUGGESTIONS.map((suggestion) => (
                  <button
                    className="secondary-button"
                    key={suggestion}
                    onClick={() => submit(suggestion)}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((message) => (
              <div
                className={`assistant-message assistant-message-${message.role}`}
                key={message.id}
              >
                {message.role === 'assistant' ? (
                  <>
                    <span className="assistant-avatar" aria-hidden="true">
                      <Bot size={15} />
                    </span>
                    <div className="assistant-bubble assistant-markdown">
                      <Markdown remarkPlugins={[remarkGfm]}>{message.content}</Markdown>
                    </div>
                  </>
                ) : (
                  <div className="assistant-bubble">{message.content}</div>
                )}
              </div>
            ))
          )}
          {send.isPending && (
            <div className="assistant-message assistant-message-assistant">
              <span className="assistant-avatar" aria-hidden="true">
                <Bot size={15} />
              </span>
              <div className="assistant-bubble assistant-thinking">
                <LoaderCircle className="assistant-spin" size={15} aria-hidden="true" />
                Looking that up…
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        <form className="assistant-composer" onSubmit={onSubmit}>
          {send.isError && (
            <p className="alert-error assistant-error" role="alert">
              {errorText(send.error)}
            </p>
          )}
          <label className="sr-only" htmlFor="assistant-input">
            Message the assistant
          </label>
          <div className="assistant-input-row">
            <textarea
              id="assistant-input"
              maxLength={MESSAGE_MAX_CHARS}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onInputKeyDown}
              placeholder="Ask a question…"
              ref={inputRef}
              rows={2}
              value={draft}
            />
            <button
              aria-label="Send message"
              className="primary-button assistant-send"
              disabled={send.isPending || !draft.trim()}
              type="submit"
            >
              <SendHorizontal size={17} aria-hidden="true" />
            </button>
          </div>
          <p className="assistant-hint">Enter to send · Shift+Enter for a new line</p>
        </form>
      </aside>
    </div>
  );
}
