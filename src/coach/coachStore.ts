// The coach's conversations. They live as long as the app is open, one per
// course line (or board), so switching tabs doesn't lose them.
import { useSyncExternalStore } from 'react';
import { search } from './analysis';
import type { NearbyPosition } from './findMoves';
import { numbered } from './findMoves';
import { buildFacts, movesText, SYSTEM, uncheckedMoves, type CoachContext } from './prompt';

export interface ChatMessage {
  id: number;
  role: 'player' | 'coach';
  text: string;
  /** For questions: the last move on the board when it was asked. */
  position?: string;
  /** For answers. */
  state?: 'checking' | 'writing' | 'done';
  error?: string;
  /** Moves in the answer that Stockfish wasn't asked about. */
  unchecked?: string[];
}

/** Earlier messages sent along, so follow-up questions make sense. */
const MEMORY = 8;
export const MAX_QUESTION = 600;

/** Times the coach may look up more moves before it has to answer. */
const LOOKUPS = 2;

/** Where the last question led, per conversation, for follow-ups like "and then Bxd4?". */
const lastAsked = new Map<string, { fen: string; followUps: NearbyPosition[] }>();

const chats = new Map<string, ChatMessage[]>();
const NONE: ChatMessage[] = [];
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
let nextId = 1;
/** The question being answered (one at a time). */
let current: { id: string; chat: string; stopped: boolean } | null = null;

function change(chat: string, update: (list: ChatMessage[]) => ChatMessage[]) {
  chats.set(chat, update(chats.get(chat) ?? NONE));
  listeners.forEach((l) => l());
}

export const useChat = (chat: string) => useSyncExternalStore(subscribe, () => chats.get(chat) ?? NONE);
export const useCoachBusy = () => useSyncExternalStore(subscribe, () => current !== null);

export function clearChat(chat: string) {
  if (current?.chat === chat) stopAnswer();
  change(chat, () => NONE);
}

export function stopAnswer() {
  if (!current) return;
  current.stopped = true;
  window.pathway?.coach?.stop(current.id);
}

export async function askCoach(chat: string, question: string, ctx: CoachContext) {
  const coach = window.pathway?.coach;
  const text = question.trim().slice(0, MAX_QUESTION);
  if (!coach || !text || current) return;

  const run = { id: `q${Date.now()}`, chat, stopped: false };
  current = run;
  const earlier = (chats.get(chat) ?? NONE).filter((m) => m.text && !m.error).slice(-MEMORY);
  const answerId = nextId + 1;
  const ply = ctx.moves.length;
  const position = ply ? numbered(ctx.history[ply - 1], ctx.moves[ply - 1]) : 'the start';
  change(chat, (l) => [
    ...l,
    { id: nextId, role: 'player', text, position },
    { id: answerId, role: 'coach', text: '', state: 'checking' },
  ]);
  nextId += 2;
  const update = (patch: (m: ChatMessage) => Partial<ChatMessage>) =>
    change(chat, (l) => l.map((m) => (m.id === answerId ? { ...m, ...patch(m) } : m)));

  try {
    const now = ctx.history[ctx.history.length - 1];
    const before = lastAsked.get(chat);
    const facts = await buildFacts(text, ctx, search, before?.fen === now ? before.followUps : []);
    // A question that names no move ("why?") keeps the previous line in mind.
    if (facts.followUps.length || before?.fen !== now) lastAsked.set(chat, { fen: now, followUps: facts.followUps });
    let told = '';
    let looked = '';
    let res: Awaited<ReturnType<typeof coach.ask>> = {};
    for (let round = 0; round <= LOOKUPS; round++) {
      if (run.stopped) return;
      update(() => ({ state: 'writing', text: '' }));
      const messages = [
        ...earlier.map((m) => ({ role: m.role, text: m.position ? `(Asked after ${m.position})\n${m.text}` : m.text })),
        { role: 'player' as const, text: `${facts.text}${looked}\n\nSTUDENT'S QUESTION (asked after ${movesText(ctx.moves, ctx.history)}):\n${text}` },
      ];
      // The conversation has to start with the player.
      while (messages[0].role === 'coach') messages.shift();
      told = messages.map((m) => m.text).join('\n');
      res = await coach.ask(run.id, { system: SYSTEM, messages, canCheck: round < LOOKUPS }, (piece) => update((m) => ({ text: m.text + piece })));
      if (!res.check?.length || run.stopped) break;
      // Asked again from the start with the new facts, so any model can take over.
      update(() => ({ state: 'checking', text: '' }));
      looked += `\n\nMoves you asked Stockfish to check:\n${await facts.check(res.check)}`;
    }
    const answer = res.text ?? '';
    update(() => ({
      text: answer,
      error: run.stopped ? undefined : res.error,
      unchecked: uncheckedMoves(answer, told),
    }));
  } catch (err) {
    console.error('Coach:', err);
    update(() => ({ error: 'service' }));
  } finally {
    current = null;
    update((m) => ({ state: 'done', text: m.text || (run.stopped ? 'Stopped.' : '') }));
  }
}

// ---------- the key ----------

let hasKey: boolean | null = null;
export async function refreshKey() {
  hasKey = (await window.pathway?.coach?.hasKey()) ?? false;
  listeners.forEach((l) => l());
}
/** Whether a key is saved; null until known. */
export const useHasKey = () => useSyncExternalStore(subscribe, () => hasKey);

export const ERRORS: Record<string, string> = {
  'no-key': 'The coach needs a free Google key. Add it in Settings.',
  'bad-key': "Google didn't accept this key. Copy the whole key again and paste it in Settings.",
  'not-allowed': "Google won't let this key use Gemini. Its free plan isn't offered in every country, and Google may want to verify your account first. Google AI Studio shows what it needs.",
  'used-up': "You've used the free questions Google allows for now. Wait a minute and try again; if it still doesn't work, the daily allowance is used up and starts fresh at midnight Pacific time.",
  'no-model': 'Google has no free model this key can use right now.',
  'no-encryption': "Windows couldn't store the key safely, so it wasn't saved.",
  offline: "Couldn't reach Google. Check your internet connection. Everything else in the app works offline.",
  timeout: 'Google took too long to answer. Try again.',
  service: 'The coach had a problem answering. Try again in a moment.',
  'no-answer': "The coach couldn't answer that. Try asking it another way.",
  'cut-off': 'The answer was cut off. Ask again to get the rest.',
};
export const errorText = (code: string) => ERRORS[code] ?? ERRORS.service;
