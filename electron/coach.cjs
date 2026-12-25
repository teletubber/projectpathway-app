// The chess coach's connection to Google's Gemini API, on its free plan.
// It runs in the main process so the player's key never reaches the page.
// The key is encrypted by Windows and kept in coach.json in the data folder.
const fs = require('node:fs');
const path = require('node:path');

const GOOGLE = 'https://generativelanguage.googleapis.com/v1beta';
const KEY_PAGE = 'https://aistudio.google.com/apikey';

// Best explanations first. Each model has its own free allowance, so when one
// is used up, busy or retired, the next takes over. The light one in third
// place is nearly always free, so a busy day doesn't mean a long wait.
const MODELS = ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.1-flash-lite'];
/**
 * A busy model can leave a question hanging. After this long without a reply,
 * the next one is asked as well, and the first to start answering wins.
 */
const PATIENCE_MS = 6000;
/** A model silent for this long is left alone for a few minutes. */
const HANGING_MS = 15000;
const ANSWER_TIMEOUT_MS = 90000;

/** Lets the model ask for Stockfish's opinion on moves it wasn't told about. */
const CHECK_MOVES = {
  functionDeclarations: [{
    name: 'check_moves',
    description: 'Asks Stockfish how good moves are and what happens after them. Use it for any move or follow-up that the FACTS do not cover.',
    parameters: {
      type: 'OBJECT',
      properties: {
        lines: {
          type: 'ARRAY',
          description: 'Up to 3 lines. Each is a list of moves in standard notation starting from the current position, for example ["d4", "exd4", "Bxd4"]; the last move is the one that is judged. It may start with a move by the side that is not to move.',
          items: { type: 'ARRAY', items: { type: 'STRING' } },
        },
      },
      required: ['lines'],
    },
  }],
};

class CoachError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function createCoach({ folder, fetch, safeStorage, base = GOOGLE, patience = PATIENCE_MS, hanging = HANGING_MS }) {
  const file = path.join(folder, 'coach.json');
  /** Models that are used up or missing: name → time (ms) to try again. */
  const resting = new Map();
  let models = null;

  function loadKey() {
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      return saved.key ? safeStorage.decryptString(Buffer.from(saved.key, 'base64')) : null;
    } catch {
      return null;
    }
  }

  async function call(url, key, options = {}) {
    try {
      return await fetch(`${base}/${url}`, {
        ...options,
        headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
      });
    } catch (err) {
      throw new CoachError(err.name === 'AbortError' || err.name === 'TimeoutError' ? 'timeout' : 'offline');
    }
  }

  const isBadKey = (status, text) => status === 401 || /API_KEY_INVALID|API key not valid|API key expired/i.test(text);

  /** The models this key can use, best first. Also shows whether the key works. */
  async function listModels(key) {
    const res = await call('models?pageSize=1000', key, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) {
      const text = await res.text();
      if (isBadKey(res.status, text)) throw new CoachError('bad-key');
      throw new CoachError(res.status === 403 ? 'not-allowed' : res.status === 429 ? 'used-up' : 'service');
    }
    const usable = ((await res.json()).models ?? [])
      .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
      .map((m) => m.name.replace(/^models\//, ''));
    const known = MODELS.filter((m) => usable.includes(m));
    // If Google has retired all of the above, use its newest plain Flash models.
    const list = known.length ? known : usable.filter((m) => /^gemini-[\d.]+-flash(-lite)?$/.test(m)).sort().reverse();
    if (!list.length) throw new CoachError('no-model');
    return list;
  }

  /** When a model that answered "too many requests" is worth trying again. */
  function restUntil(text) {
    if (/PerDay|"?limit"?: 0\b/i.test(text)) return Date.now() + 60 * 60 * 1000;
    const wait = /"retryDelay":\s*"(\d+)/.exec(text);
    return Date.now() + (wait ? Math.min(Number(wait[1]), 300) + 1 : 60) * 1000;
  }

  /** Reads Google's answer as it is written. Returns the lines it wants checked first, if any. */
  async function readStream(res, onText) {
    const decoder = new TextDecoder();
    let buffer = '';
    let finish = '';
    let any = false;
    const check = [];
    const line = (l) => {
      if (!l.startsWith('data:')) return;
      const data = JSON.parse(l.slice(5));
      const candidate = data.candidates?.[0];
      if (data.promptFeedback?.blockReason) finish = 'BLOCKED';
      if (candidate?.finishReason) finish = candidate.finishReason;
      for (const part of candidate?.content?.parts ?? []) {
        const lines = part.functionCall?.name === 'check_moves' && part.functionCall.args?.lines;
        if (Array.isArray(lines)) check.push(...lines.filter(Array.isArray).map((l) => l.map(String)));
      }
      const text = (candidate?.content?.parts ?? []).filter((p) => p.text && !p.thought).map((p) => p.text).join('');
      if (text) {
        any = true;
        onText(text);
      }
    };
    try {
      for await (const chunk of res.body) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop();
        lines.forEach(line);
      }
      if (buffer.trim()) line(buffer.trim());
    } catch (err) {
      throw new CoachError(any ? 'cut-off' : err.name === 'AbortError' || err.name === 'TimeoutError' ? 'timeout' : 'offline');
    }
    if (check.length) return check;
    if (!any) throw new CoachError(finish && finish !== 'STOP' ? 'no-answer' : 'service');
    if (finish !== 'STOP') throw new CoachError('cut-off');
    return null;
  }

  return {
    keyPage: KEY_PAGE,
    hasKey: () => !!loadKey(),

    async setKey(raw) {
      const key = String(raw ?? '').trim();
      if (!key || /[^\x21-\x7e]/.test(key)) throw new CoachError('bad-key');
      if (!safeStorage.isEncryptionAvailable()) throw new CoachError('no-encryption');
      models = await listModels(key);
      resting.clear();
      fs.writeFileSync(file, JSON.stringify({ key: safeStorage.encryptString(key).toString('base64') }), 'utf8');
    },

    removeKey() {
      models = null;
      fs.rmSync(file, { force: true });
    },

    /** Asks the coach; `onText` gets the answer piece by piece. */
    async ask({ system, messages, canCheck }, onText, signal) {
      const key = loadKey();
      if (!key) throw new CoachError('no-key');
      models ??= await listModels(key);
      const stop = AbortSignal.any([signal, AbortSignal.timeout(ANSWER_TIMEOUT_MS)]);
      const body = (thinking) =>
        JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: messages.map((m) => ({ role: m.role === 'coach' ? 'model' : 'user', parts: [{ text: m.text }] })),
          ...(canCheck ? { tools: [CHECK_MOVES] } : {}),
          generationConfig: { maxOutputTokens: 8192, ...(thinking ? { thinkingConfig: { thinkingLevel: 'low' } } : {}) },
        });

      let problem = 'used-up';
      const post = (model, thinking, stopOne) =>
        call(`models/${model}:streamGenerateContent?alt=sse`, key, {
          method: 'POST', body: body(thinking), signal: AbortSignal.any([stop, stopOne]),
        });

      /** Asks one model. Gives back its reply, or null when the next one should be tried. */
      const tryModel = async (model, control) => {
        const timer = setTimeout(() => {
          resting.set(model, Date.now() + 5 * 60 * 1000);
          problem = 'timeout';
          control.abort();
        }, hanging);
        try {
          let res = await post(model, true, control.signal);
          let text = res.ok ? '' : await res.text();
          if (res.status === 400 && /thinking/i.test(text)) {
            res = await post(model, false, control.signal);
            text = res.ok ? '' : await res.text();
          }
          if (res.ok) return { model, res, control };
          if (isBadKey(res.status, text)) throw new CoachError('bad-key');
          if (res.status === 429) {
            resting.set(model, restUntil(text));
            problem = 'used-up';
          } else if (res.status === 404) {
            resting.set(model, Infinity);
            problem = 'service';
          } else if (res.status === 403) {
            problem = 'not-allowed';
          } else if (res.status >= 500) {
            resting.set(model, Date.now() + 30000);
            problem = 'service';
          } else {
            console.error('Coach request refused:', res.status, text.slice(0, 500));
            throw new CoachError('service');
          }
          return null;
        } catch (err) {
          // Stopped by us (too slow, or another model was first): not an error.
          if (control.signal.aborted && !stop.aborted) return null;
          throw err;
        } finally {
          clearTimeout(timer);
        }
      };

      const waiting = models.filter((m) => (resting.get(m) ?? 0) <= Date.now());
      const running = new Map();
      try {
        while (waiting.length || running.size) {
          if (waiting.length) {
            const model = waiting.shift();
            const control = new AbortController();
            running.set(control, tryModel(model, control).then((reply) => ({ control, reply })));
          }
          let timer;
          const slow = new Promise((resolve) => {
            if (waiting.length) timer = setTimeout(resolve, patience, null);
          });
          const first = await Promise.race([...running.values(), slow]).finally(() => clearTimeout(timer));
          if (!first) continue;
          running.delete(first.control);
          if (!first.reply) continue;
          for (const other of running.keys()) other.abort();
          const check = await readStream(first.reply.res, onText);
          return { model: first.reply.model, check };
        }
      } finally {
        for (const [other, work] of running) {
          work.catch(() => {});
          other.abort();
        }
      }
      throw new CoachError(problem);
    },
  };
}

module.exports = { createCoach, CoachError };
