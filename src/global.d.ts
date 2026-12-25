declare module '*.css';
declare module '*.png' {
  const url: string;
  export default url;
}

interface Window {
  pathway?: {
    versions: { app: string; electron: string; chrome: string; node: string };
    openPage?: (url: string) => Promise<void>;
    progress: { load: () => string | null; save: (text: string) => boolean };
    store?: { load: (name: string) => string | null; save: (name: string, text: string) => boolean };
    games?: {
      player: (site: 'lichess' | 'chesscom', username: string) => Promise<{ username?: string; error?: string }>;
      rating: (site: 'lichess' | 'chesscom', username: string) => Promise<{ rating?: number; kind?: string; games?: number; error?: string }>;
      list: (
        site: 'lichess' | 'chesscom',
        username: string,
        options: { max?: number; before?: number },
      ) => Promise<{ games?: unknown[]; more?: boolean; error?: string }>;
      open: (url: string) => Promise<void>;
    };
    coach?: {
      hasKey: () => Promise<boolean>;
      setKey: (key: string) => Promise<{ error?: string }>;
      removeKey: () => Promise<{ error?: string }>;
      openKeyPage: () => Promise<void>;
      stop: (id: string) => void;
      ask: (
        id: string,
        request: { system: string; messages: { role: 'player' | 'coach'; text: string }[]; canCheck?: boolean },
        onText: (text: string) => void,
      ) => Promise<{ error?: string; model?: string; text?: string; check?: string[][] }>;
    };
  };
}
