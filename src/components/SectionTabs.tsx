import { SECTIONS, type Section } from '../courses/sections';

/** Openings / Midgames / Endgames. */
export default function SectionTabs({ value, onChange }: { value: Section; onChange: (s: Section) => void }) {
  return (
    <div className="segmented section-tabs" role="tablist" aria-label="Part of the game">
      {SECTIONS.map((s) => (
        <button key={s.id} role="tab" aria-selected={value === s.id} className={value === s.id ? 'on' : ''} onClick={() => onChange(s.id)}>
          {s.label}
        </button>
      ))}
    </div>
  );
}
