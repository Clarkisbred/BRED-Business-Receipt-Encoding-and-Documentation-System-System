import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { CircleAlert, Plus, Send, ShieldCheck } from 'lucide-react';
import { saveModuleRecord } from '../api/modules';
import { DuckyAvatar, ProfileAvatar } from './IdentityAvatar';
import { DuckyMarkdown } from './DuckyMarkdown';

interface DuckyWorkspaceProps {
  active: boolean;
  userId: string;
  userName: string;
  userEmail: string;
}

interface DuckyMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  attachments?: string[];
}

interface DuckyConversation {
  id: string;
  title: string;
  messages: DuckyMessage[];
}

function uniqueId(): string {
  return globalThis.crypto?.randomUUID?.()
    ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function createConversation(): DuckyConversation {
  return { id: uniqueId(), title: 'New chat', messages: [] };
}

function titleFromQuestion(question: string): string {
  const title = question.replace(/\s+/g, ' ').trim();
  return title.length > 34 ? `${title.slice(0, 34).trimEnd()}…` : title || 'New chat';
}

function conversationPreview(conversation: DuckyConversation): string {
  const lastUserMessage = [...conversation.messages].reverse().find((message) => message.role === 'user');
  return lastUserMessage?.content ?? 'No messages yet';
}

function promptHistory(messages: DuckyMessage[]): string[] {
  const limit = 12_000;
  let remaining = limit;
  const history: string[] = [];
  for (const message of [...messages].slice(-20).reverse()) {
    if (remaining <= 0) break;
    const prefix = `${message.role === 'user' ? 'User' : 'Ducky'}: `;
    const contentLimit = Math.min(remaining - prefix.length, 4_000 - prefix.length);
    if (contentLimit <= 0) break;
    const included = `${prefix}${message.content.slice(0, contentLimit)}`;
    history.push(included);
    remaining -= included.length;
  }
  return history.reverse();
}

const DUCKY_ATTACHMENT_EXTENSIONS = new Set([
  'xlsx', 'xls', 'csv', 'pdf', 'docx', 'pptx', 'txt', 'md', 'json',
  'png', 'jpg', 'jpeg', 'bmp', 'tif', 'tiff',
]);
const MAX_DUCKY_ATTACHMENT_COUNT = 10;
const MAX_DUCKY_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const MAX_DUCKY_TOTAL_ATTACHMENT_BYTES = 50 * 1024 * 1024;

function fileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Could not read ${file.name}. Please choose it again.`));
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error(`Could not read ${file.name}. Please choose it again.`));
        return;
      }
      resolve(reader.result.slice(reader.result.indexOf(',') + 1));
    };
    reader.readAsDataURL(file);
  });
}

export function DuckyWorkspace({ active, userId, userName, userEmail }: DuckyWorkspaceProps) {
  const [conversations, setConversations] = useState<DuckyConversation[]>(() => [createConversation()]);
  const [activeId, setActiveId] = useState(() => conversations[0]?.id ?? '');
  const [question, setQuestion] = useState('');
  const [attachments, setAttachments] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typing, setTyping] = useState<{ messageId: string; content: string } | null>(null);
  const [announcedResponse, setAnnouncedResponse] = useState('');
  const transcriptRef = useRef<HTMLDivElement>(null);
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const previousUserId = useRef(userId);
  const typingMessageId = typing?.messageId;

  useEffect(() => {
    if (previousUserId.current === userId) return;
    previousUserId.current = userId;
    const next = createConversation();
    setConversations([next]);
    setActiveId(next.id);
    setQuestion('');
    setAttachments([]);
    setError(null);
    setTyping(null);
    setAnnouncedResponse('');
  }, [userId]);

  useEffect(() => {
    if (!typingMessageId) return;
    const answer = conversations
      .flatMap((conversation) => conversation.messages)
      .find((message) => message.id === typingMessageId)?.content;
    if (!answer) return;

    const steps = Math.min(220, Math.max(12, Math.ceil(answer.length / 3)));
    const chunkSize = Math.max(1, Math.ceil(answer.length / steps));
    const delay = Math.min(32, Math.max(16, 5_000 / steps));
    let cursor = 0;
    const timer = window.setInterval(() => {
      cursor = Math.min(answer.length, cursor + chunkSize);
      setTyping({ messageId: typingMessageId, content: answer.slice(0, cursor) });
      if (cursor >= answer.length) {
        window.clearInterval(timer);
        setTyping(null);
        setAnnouncedResponse(answer);
      }
    }, delay);

    return () => window.clearInterval(timer);
  }, [typingMessageId]);

  const activeConversation = useMemo(
    () => conversations.find((conversation) => conversation.id === activeId) ?? conversations[0],
    [activeId, conversations],
  );

  useEffect(() => {
    const transcript = transcriptRef.current;
    if (transcript) transcript.scrollTop = transcript.scrollHeight;
  }, [activeConversation?.messages]);

  function updateConversation(id: string, update: (conversation: DuckyConversation) => DuckyConversation) {
    setConversations((current) => current.map((conversation) => (
      conversation.id === id ? update(conversation) : conversation
    )));
  }

  function startNewChat() {
    const conversation = createConversation();
    setConversations((current) => [conversation, ...current]);
    setActiveId(conversation.id);
    setQuestion('');
    setAttachments([]);
    setError(null);
    setAnnouncedResponse('');
  }

  function addAttachments(fileList: FileList | null) {
    if (!fileList?.length) return;
    const incoming = Array.from(fileList);
    const next = [...attachments];
    for (const file of incoming) {
      const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
      if (!DUCKY_ATTACHMENT_EXTENSIONS.has(extension)) {
        setError('Choose a supported document or image file.');
        return;
      }
      if (file.size === 0) {
        setError(`${file.name} is empty. Choose a different file.`);
        return;
      }
      if (file.size > MAX_DUCKY_ATTACHMENT_BYTES) {
        setError('Each attachment must be 20 MiB or smaller.');
        return;
      }
      if (next.some((existing) => existing.name === file.name
          && existing.size === file.size && existing.lastModified === file.lastModified)) {
        continue;
      }
      next.push(file);
    }
    if (next.length > MAX_DUCKY_ATTACHMENT_COUNT) {
      setError(`Attach no more than ${MAX_DUCKY_ATTACHMENT_COUNT} files at a time.`);
      return;
    }
    if (next.reduce((total, file) => total + file.size, 0) > MAX_DUCKY_TOTAL_ATTACHMENT_BYTES) {
      setError('Attachments must total 50 MiB or less.');
      return;
    }
    setAttachments(next);
    setError(null);
  }

  async function askDucky(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const prompt = question.trim()
      || (attachments.length > 0 ? 'Please review the attached document and summarize its contents.' : '');
    const conversation = activeConversation;
    if (!prompt || !conversation || sending) return;
    const selectedAttachments = attachments;

    setSending(true);
    setError(null);
    const userMessage: DuckyMessage = {
      id: uniqueId(),
      role: 'user',
      content: prompt,
      createdAt: new Date().toISOString(),
      attachments: selectedAttachments.map((file) => file.name),
    };
    updateConversation(conversation.id, (current) => ({
      ...current,
      title: current.messages.length === 0 ? titleFromQuestion(prompt) : current.title,
      messages: [...current.messages, userMessage],
    }));

    try {
      const encodedAttachments = await Promise.all(selectedAttachments.map(async (file) => ({
        name: file.name,
        data: await fileAsBase64(file),
      })));
      const response = await saveModuleRecord('DUCKY', 'ask', {
        question: prompt,
        history: promptHistory(conversation.messages),
        ...(encodedAttachments.length > 0 ? { attachments: encodedAttachments } : {}),
      });
      const answer = response.rows[0]?.values.answer;
      if (typeof answer !== 'string' || !answer.trim()) {
        throw new Error('Ducky returned an empty response. Please try again.');
      }
      const assistantMessage: DuckyMessage = {
        id: uniqueId(),
        role: 'assistant',
        content: answer,
        createdAt: new Date().toISOString(),
      };
      updateConversation(conversation.id, (current) => ({
        ...current,
        messages: [...current.messages, assistantMessage],
      }));
      setTyping({ messageId: assistantMessage.id, content: '' });
      setAnnouncedResponse('');
      if (activeId === conversation.id) {
        setQuestion('');
        setAttachments([]);
      }
    } catch (askError) {
      updateConversation(conversation.id, (current) => ({
        ...current,
        messages: current.messages.filter((message) => message.id !== userMessage.id),
      }));
      setError(askError instanceof Error ? askError.message : 'Ducky could not complete that request.');
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="ducky-page" aria-label="Ducky chat" hidden={!active}>
      <aside className="ducky-sidebar panel">
        <div className="ducky-sidebar-heading">
          <div>
            <h2>Chats</h2>
            <p>Your conversations in this session</p>
          </div>
          <button className="button button-quiet ducky-new-chat" type="button" onClick={startNewChat}>
            <Plus size={16} aria-hidden="true" />
            New chat
          </button>
        </div>
        <nav className="ducky-conversation-list" aria-label="Recent chats">
          {conversations.map((conversation) => (
            <button
              className={`ducky-conversation${conversation.id === activeConversation?.id ? ' is-selected' : ''}`}
              type="button"
              key={conversation.id}
              aria-current={conversation.id === activeConversation?.id ? 'page' : undefined}
              onClick={() => {
                setActiveId(conversation.id);
                setAttachments([]);
                setError(null);
              }}
            >
              <DuckyAvatar className="ducky-conversation-icon" />
              <span className="ducky-conversation-copy">
                <strong>{conversation.title}</strong>
                <small>{conversationPreview(conversation)}</small>
              </span>
            </button>
          ))}
        </nav>
        <div className="ducky-privacy-note">
          <ShieldCheck size={17} aria-hidden="true" />
          <p>Private BRED records are not shared unless you approve a request.</p>
        </div>
      </aside>

      <section className="ducky-thread panel" aria-label="Ducky conversation">
        <header className="ducky-thread-header">
          <DuckyAvatar className="ducky-avatar" />
          <div>
            <h2>Ducky</h2>
            <p>BRED AI assistant</p>
          </div>
          <span className="ducky-protection"><ShieldCheck size={15} aria-hidden="true" /> Private data protected</span>
        </header>

        <div className="ducky-transcript" ref={transcriptRef} role="log" aria-live="polite" aria-relevant="additions">
          {activeConversation?.messages.length ? (
            activeConversation.messages.map((message) => (
              <article className={`ducky-message is-${message.role}`} key={message.id}>
                {message.role === 'assistant'
                  ? <DuckyAvatar className="ducky-message-avatar" />
                  : <ProfileAvatar
                      className="ducky-message-avatar ducky-user-avatar"
                      name={userName}
                      email={userEmail}
                    />}
                <div className={`ducky-message-content${typing?.messageId === message.id ? ' is-typewriting' : ''}`}>
                  {message.attachments && message.attachments.length > 0 && (
                    <ul className="ducky-message-attachments" aria-label="Attached files">
                      {message.attachments.map((fileName) => <li key={fileName}>{fileName}</li>)}
                    </ul>
                  )}
                  {message.role === 'assistant' ? (
                    <DuckyMarkdown
                      content={typing?.messageId === message.id ? typing.content : message.content}
                      typing={typing?.messageId === message.id}
                    />
                  ) : <DuckyMarkdown content={message.content} variant="user" />}
                  <time dateTime={message.createdAt}>
                    {new Date(message.createdAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                  </time>
                </div>
              </article>
            ))
          ) : (
            <div className="ducky-welcome">
              <DuckyAvatar className="ducky-welcome-avatar" />
              <h3>How can I help?</h3>
              <p>Ask a question to get started. Ducky can help with your work, explain BRED features, and think through next steps.</p>
            </div>
          )}
          {sending && (
            <div className="ducky-typing" role="status" aria-label="Ducky is thinking">
              <DuckyAvatar className="ducky-message-avatar" />
              <span>Ducky is thinking</span>
              <span className="ducky-thinking-dots" aria-hidden="true">
                <i /><i /><i />
              </span>
            </div>
          )}
        </div>
        <span className="visually-hidden" role="status" aria-atomic="true">{announcedResponse}</span>

        {error && (
          <div className="ducky-error" role="alert">
            <CircleAlert size={16} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form className="ducky-composer" onSubmit={(event) => void askDucky(event)}>
          <label className="visually-hidden" htmlFor="ducky-question">Message Ducky</label>
          <div className="ducky-composer-field">
            <textarea
              id="ducky-question"
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              maxLength={4000}
              rows={2}
              placeholder="Message Ducky… (Enter to send, Shift+Enter for a new line)"
              disabled={sending}
            />
            <button
              className="ducky-attach"
              type="button"
              aria-label="Attach files"
              title="Attach files"
              disabled={sending}
              onClick={() => attachmentInputRef.current?.click()}
            >
              <Plus size={18} aria-hidden="true" />
            </button>
            <input
              ref={attachmentInputRef}
              hidden
              type="file"
              aria-hidden="true"
              tabIndex={-1}
              accept={[...DUCKY_ATTACHMENT_EXTENSIONS].map((extension) => `.${extension}`).join(',')}
              multiple
              disabled={sending}
              onChange={(event) => {
                addAttachments(event.currentTarget.files);
                event.currentTarget.value = '';
              }}
            />
          </div>
          {attachments.length > 0 && (
            <ul className="ducky-pending-attachments" aria-label="Files ready to send">
              {attachments.map((file, index) => (
                <li key={`${file.name}-${file.size}-${file.lastModified}`}>
                  <span>{file.name}</span>
                  <button
                    className="ducky-remove-attachment"
                    type="button"
                    aria-label={`Remove ${file.name}`}
                    disabled={sending}
                    onClick={() => setAttachments((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="ducky-composer-footer">
            <p>Your prompt and chat context are sent to the configured AI provider. Attachments are read locally and not shared. BRED records are excluded unless you approve their use.</p>
            <button className="button button-primary ducky-send" type="submit" disabled={sending || (!question.trim() && attachments.length === 0)}>
              <Send size={16} aria-hidden="true" />
              <span>{sending ? 'Thinking…' : 'Send'}</span>
            </button>
          </div>
        </form>
      </section>
    </section>
  );
}
