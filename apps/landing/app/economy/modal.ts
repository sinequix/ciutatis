/**
 * What a dialog and the chat drawer do to the page behind them: it stays still while one of them is open, and the keyboard
 * goes back to where it was.
 */

interface Still {
  style: { overflow: string };
}

const held = new WeakMap<Still, { count: number; before: string }>();

/**
 * Keeps the page still until what this gives back is called. It is a count: two dialogs can overlap and close in any order,
 * and each one putting back what it had found would leave the page still for ever.
 */
export function holdStill(root: Still): () => void {
  const hold = held.get(root) ?? { count: 0, before: root.style.overflow };
  hold.count += 1;
  held.set(root, hold);
  root.style.overflow = "hidden";
  let done = false;
  return () => {
    if (done) return;
    done = true;
    hold.count -= 1;
    if (hold.count > 0) return;
    root.style.overflow = hold.before;
    held.delete(root);
  };
}

/** What had the focus and everything around it, up to the body. Read when the dialog opens: later it can be gone. */
export function trailOf<T extends { parentElement: T | null }>(opener: T | null, body: T): T[] {
  const trail: T[] = [];
  for (let node = opener; node && node !== body; node = node.parentElement) trail.push(node);
  return trail;
}

/** The first of them that is still on the page, and not inside a dialog that is closed. */
export function backTo<T extends { isConnected: boolean; closest: (selector: string) => unknown }>(trail: T[]): T | null {
  return trail.find((node) => node.isConnected && !node.closest("dialog:not([open])")) ?? null;
}

/** Puts the focus on something that may not take it by itself, like the strip a button was in. */
export function focusOn(node: HTMLElement) {
  node.focus({ preventScroll: true });
  if (document.activeElement === node || node.hasAttribute("tabindex")) return;
  node.setAttribute("tabindex", "-1");
  node.addEventListener("blur", () => node.removeAttribute("tabindex"), { once: true });
  node.focus({ preventScroll: true });
}
