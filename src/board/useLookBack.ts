import { useState } from 'react';

/**
 * Looking back at an earlier position of a line without changing where the
 * player is. `ply` is how many moves have been played (in line `line`, when
 * there are several); a new move always brings the board back to the present.
 */
export function useLookBack(ply: number, line = 0) {
  const [look, setLook] = useState<{ line: number; from: number; at: number } | null>(null);
  const lookingBack = !!look && look.line === line && look.from === ply && look.at < ply;
  return {
    /** The move number the board shows. */
    shown: lookingBack ? look.at : ply,
    lookingBack,
    show: (at: number) => setLook({ line, from: ply, at }),
  };
}
