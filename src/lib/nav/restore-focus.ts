/**
 * Focus a control after a dialog/drawer unmounts. Safari often drops a
 * synchronous focus() when the previously focused node lived inside the
 * removed dialog, so we retry on the next animation frames.
 */
export function restoreFocusTo(element: HTMLElement | null | undefined): void {
  if (!element) return;

  const focus = () => {
    try {
      element.focus({ preventScroll: true });
    } catch {
      element.focus();
    }
  };

  focus();

  if (typeof requestAnimationFrame !== "function") {
    if (typeof setTimeout === "function") {
      setTimeout(() => {
        if (typeof document !== "undefined" && document.activeElement !== element) focus();
      }, 0);
    }
    return;
  }

  requestAnimationFrame(() => {
    if (typeof document === "undefined" || document.activeElement === element) return;
    focus();
    requestAnimationFrame(() => {
      if (typeof document !== "undefined" && document.activeElement !== element) focus();
    });
  });
}
