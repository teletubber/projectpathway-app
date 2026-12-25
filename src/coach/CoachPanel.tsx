import { useEffect, useRef, useState, type ReactNode } from 'react';
import { openSettings } from '../settings/openSettings';
import {
  askCoach, clearChat, errorText, MAX_QUESTION, refreshKey, stopAnswer, useChat, useCoachBusy, useHasKey, type ChatMessage,
} from './coachStore';
import type { CoachContext } from './prompt';

/** Bold text and simple lists; everything else is shown as written. */
function Formatted({ text }: { text: string }) {
  const inline = (s: string) =>
    s.split(/(\*\*[^*]+\*\*)/).map((part, i) => (/^\*\*[^*]+\*\*$/.test(part) ? <strong key={i}>{part.slice(2, -2)}</strong> : part));
  const blocks: ReactNode[] = [];
  let items: string[] = [];
  const endList = () => {
    if (items.length) blocks.push(<ul key={blocks.length}>{items.map((t, i) => <li key={i}>{inline(t)}</li>)}</ul>);
    items = [];
  };
  for (const line of text.split('\n')) {
    const item = /^\s*(?:[-*•]|\d+[.)])\s+(?![a-h]?[KQRBNO]?[a-h]?x?[a-h][1-8]\b)(.*)$/.exec(line);
    if (item) items.push(item[1]);
    else {
      endList();
      if (line.trim()) blocks.push(<p key={blocks.length}>{inline(line.replace(/^#+\s*/, ''))}</p>);
    }
  }
  endList();
  return <>{blocks}</>;
}

function Message({ m }: { m: ChatMessage }) {
  if (m.role === 'player') {
    return (
      <div className="chat-msg player">
        <div className="chat-pos">after {m.position}</div>
        {m.text}
      </div>
    );
  }
  return (
    <div className="chat-msg coach">
      <Formatted text={m.text} />
      {m.state === 'checking' && <p className="muted">Checking the moves with Stockfish…</p>}
      {m.state === 'writing' && !m.text && <p className="muted">Thinking…</p>}
      {m.error && <p className="chat-error">{errorText(m.error)}</p>}
      {!!m.unchecked?.length && (
        <p className="muted small">Not checked by Stockfish: {m.unchecked.join(', ')}. Try {m.unchecked.length === 1 ? 'it' : 'them'} on the board to be sure.</p>
      )}
    </div>
  );
}

function CoachPanel({ chat, getContext, quiz }: { chat: string; getContext: () => CoachContext; quiz: boolean }) {
  const messages = useChat(chat);
  const busy = useCoachBusy();
  const hasKey = useHasKey();
  const [draft, setDraft] = useState('');
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void refreshKey();
  }, []);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [messages]);

  if (!window.pathway?.coach) return <p className="muted">The coach works in the ProjectPathway app.</p>;
  if (hasKey === null) return null;
  if (!hasKey) {
    return (
      <div className="move-card">
        <div className="move-card-head">Meet your chess coach</div>
        <p>Ask why a move is good, why another one fails, or what to do next. Stockfish checks the moves and an online AI explains them.</p>
        <p>It's free, but it needs a key from your Google account. Settings shows you how to get one.</p>
        <button className="primary coach-setup" onClick={openSettings}>Set up the coach</button>
      </div>
    );
  }

  const send = (text: string) => {
    if (busy || !text.trim()) return;
    void askCoach(chat, text, getContext());
    setDraft('');
  };
  const ideas = quiz
    ? ['What should I look for here?', 'What does my opponent want?', 'Why did they play that?']
    : ['Why is the last move good?', 'What are the best moves here?', 'What is the plan for each side?'];

  return (
    <div className="coach-panel">
      <div className="chat-list" ref={list} aria-live="polite">
        {messages.length === 0 && (
          <p className="muted">
            Ask about the position on the board, for example “why not Nxe5?”.
            {quiz && " While it's your turn, the coach gives hints without telling you the move."}
          </p>
        )}
        {messages.map((m) => <Message key={m.id} m={m} />)}
      </div>
      <div className="chips">
        {ideas.map((i) => <button key={i} className="chip" disabled={busy} onClick={() => send(i)}>{i}</button>)}
      </div>
      <form
        className="chat-form"
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
      >
        <textarea
          value={draft}
          rows={2}
          maxLength={MAX_QUESTION}
          placeholder="Ask the coach…"
          aria-label="Ask the coach"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send(draft);
            }
          }}
        />
        {busy
          ? <button type="button" onClick={stopAnswer}>Stop</button>
          : <button type="submit" className="primary" disabled={!draft.trim()}>Ask</button>}
      </form>
      <div className="chat-foot muted small">
        <span>AI can make mistakes. Google may read what you type.</span>
        {messages.length > 0 && <button className="link small" onClick={() => clearChat(chat)}>Clear chat</button>}
      </div>
    </div>
  );
}

/** Which tab was open last, so it stays open from line to line. */
let lastTab: 'lesson' | 'coach' = 'lesson';

/** The side panel's two tabs: the usual content, and the coach. */
export default function CoachTabs({ chat, getContext, quiz = false, label = 'Lesson', children }: {
  /** Which conversation to show. */
  chat: string;
  getContext: () => CoachContext;
  /** The player still has to find the move. */
  quiz?: boolean;
  label?: string;
  children: ReactNode;
}) {
  const [tab, setTab] = useState(lastTab);
  const choose = (t: 'lesson' | 'coach') => {
    lastTab = t;
    setTab(t);
  };
  return (
    <>
      <div className="segmented side-tabs">
        <button className={tab === 'lesson' ? 'on' : ''} onClick={() => choose('lesson')}>{label}</button>
        <button className={tab === 'coach' ? 'on' : ''} onClick={() => choose('coach')}>Ask the coach</button>
      </div>
      <div style={{ display: tab === 'lesson' ? 'contents' : 'none' }}>{children}</div>
      {tab === 'coach' && <CoachPanel chat={chat} getContext={getContext} quiz={quiz} />}
    </>
  );
}
