import { useEffect, useRef, useState } from 'react';
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Key } from 'chessground/types';

interface Props {
  fen: string;
  lastMove?: [string, string];
  size?: number;
  orientation?: 'white' | 'black';
}

/** A small read-only board. It only draws itself once scrolled into view. */
export default function MiniBoard({ fen, lastMove, size = 64, orientation = 'white' }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const node = el.current!;
    const obs = new IntersectionObserver(([e]) => e.isIntersecting && setVisible(true), { rootMargin: '200px' });
    obs.observe(node);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const config = {
      fen,
      orientation,
      viewOnly: true,
      coordinates: false,
      lastMove: lastMove as Key[] | undefined,
      animation: { enabled: false },
      drawable: { enabled: false, visible: false },
    };
    if (!api.current) api.current = Chessground(el.current!, config);
    else api.current.set(config);
  }, [visible, fen, lastMove, orientation]);

  useEffect(() => () => api.current?.destroy(), []);

  return <div ref={el} className="miniboard" style={{ width: size, height: size }} />;
}
