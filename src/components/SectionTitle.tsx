import type { ReactNode } from "react";

/** Quiet section heading: a short label followed by a hairline rule. */
export default function SectionTitle({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <div className="mb-5 flex items-center gap-3">
      <h2 id={id} className="shrink-0 text-sm font-semibold text-zinc-200">
        {children}
      </h2>
      <hr className="flex-1 border-t border-white/[0.06]" />
    </div>
  );
}
