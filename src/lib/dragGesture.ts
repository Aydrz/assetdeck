import type React from "react";

export const DRAG_THRESHOLD_PX = 6;

// Win32 OLE DoDragDrop requires MK_LBUTTON held while initiating the drag.
export function startPointerDragGesture(
  event: React.PointerEvent,
  onTriggerDrag: () => void,
  onShortClick?: () => void
): void {
  if (event.button !== 0) return;
  const startX = event.clientX;
  const startY = event.clientY;
  let triggered = false;

  const cleanup = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", cleanup);
  };

  const onMove = (moveEvent: PointerEvent) => {
    if (triggered) return;
    const dist = Math.hypot(
      moveEvent.clientX - startX,
      moveEvent.clientY - startY
    );
    if (dist >= DRAG_THRESHOLD_PX) {
      triggered = true;
      cleanup();
      onTriggerDrag();
    }
  };

  const onUp = () => {
    const wasTriggered = triggered;
    cleanup();
    if (!wasTriggered && onShortClick) {
      onShortClick();
    }
  };

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", cleanup);
}
