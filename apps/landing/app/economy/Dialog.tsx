import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { backTo, focusOn, holdStill, trailOf } from "./modal";
import { FOCUS_RING } from "./shell";

/**
 * A modal dialog. The browser's own `<dialog>` keeps the keyboard inside, puts the page behind out of
 * reach of a screen reader, and gives the focus back to what opened it. It has no animation.
 */
export function Dialog({
  title,
  closeLabel,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const node = useRef<HTMLDialogElement>(null);
  const heading = useId();

  useLayoutEffect(() => {
    const dialog = node.current;
    if (!dialog) return;
    const trail = trailOf(document.activeElement as HTMLElement | null, document.body);
    dialog.showModal();
    const release = holdStill(document.documentElement);
    return () => {
      release();
      dialog.close();
      // At once, so a dialog that takes the place of this one finds the same opener.
      if (trail[0]?.isConnected) trail[0].focus({ preventScroll: true });
      // What opened it can go away with it, in the same step. Then the focus is nowhere, and goes to what was around it.
      queueMicrotask(() => {
        const next = backTo(trail);
        if (next && (!document.activeElement || document.activeElement === document.body)) focusOn(next);
      });
    };
  }, []);

  return (
    <dialog
      ref={node}
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // A browser may close it on a second Escape without asking. The event of a close of ours comes when it is open again, or gone.
      onClose={() => {
        if (node.current && !node.current.open) onClose();
      }}
      // Escape is this dialog's: the page has its own uses for the key.
      onKeyDown={(event) => event.stopPropagation()}
      className={`m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100vw-1.5rem)] ${wide ? "max-w-2xl" : "max-w-lg"} overflow-y-auto overscroll-contain rounded-lg border border-[var(--border-strong)] bg-[var(--page)] p-0 text-[var(--ink)] shadow-2xl backdrop:bg-[color-mix(in_srgb,var(--ink)_45%,transparent)]`}
    >
      <header className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-4 py-3 sm:px-6">
        <h2 id={heading} className="min-w-0 font-serif text-xl [overflow-wrap:anywhere]">
          {title}
        </h2>
        <button type="button" onClick={onClose} aria-label={closeLabel} className={`grid h-8 w-8 shrink-0 place-items-center rounded text-[var(--muted-strong)] hover:bg-[var(--border)] hover:text-[var(--ink)] ${FOCUS_RING}`}>
          <X className="h-4 w-4" />
        </button>
      </header>
      <div className="px-4 py-4 sm:px-6">{children}</div>
    </dialog>
  );
}
