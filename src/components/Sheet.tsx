import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { CloseIcon } from './Icons';

interface Props {
  labelledBy: string;
  /** Accessible name for the round close button. */
  closeLabel?: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Native modal <dialog> pinned to the bottom on phones, centred sheet on desktop.
 * It owns the grab handle, the close button and both exit paths:
 *  - Esc / backdrop / close button: CSS slide-down, then onClose after 230 ms.
 *  - Dragging the handle down: the panel follows the finger, then either snaps
 *    back or continues off-screen and closes.
 */
export function Sheet({ labelledBy, closeLabel = '关闭面板', onClose, children, className = '' }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const closingRef = useRef(false);
  const [exiting, setExiting] = useState(false);
  const finishTimer = useRef<number | null>(null);
  const drag = useRef({
    active: false,
    pointerId: 0,
    startX: 0,
    startY: 0,
    lastY: 0,
    lastT: 0,
    vy: 0,
    dy: 0,
    axis: null as null | 'v' | 'h',
  });

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    // A child's React autoFocus fires before showModal(), when the dialog is still
    // closed and cannot take focus; apply it again once the dialog is open.
    dialog.querySelector<HTMLElement>('[data-sheet-autofocus]')?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
      if (finishTimer.current !== null) window.clearTimeout(finishTimer.current);
      if (dialog.open) dialog.close();
    };
  }, []);

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    if (prefersReducedMotion()) {
      onCloseRef.current();
      return;
    }
    setExiting(true);
    finishTimer.current = window.setTimeout(() => onCloseRef.current(), 230);
  }, []);

  function onGrabDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (closingRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    drag.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastY: e.clientY,
      lastT: performance.now(),
      vy: 0,
      dy: 0,
      axis: null,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* capture is best-effort */
    }
    panelRef.current?.classList.add('is-dragging');
  }

  function onGrabMove(e: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d.active || e.pointerId !== d.pointerId) return;
    const dy = e.clientY - d.startY;
    const dx = e.clientX - d.startX;
    if (!d.axis) {
      if (Math.abs(dy) < 5 && Math.abs(dx) < 5) return;
      d.axis = Math.abs(dy) >= Math.abs(dx) ? 'v' : 'h';
    }
    if (d.axis !== 'v') return;
    const now = performance.now();
    const dt = now - d.lastT;
    if (dt > 0) {
      d.vy = (e.clientY - d.lastY) / dt;
      d.lastY = e.clientY;
      d.lastT = now;
    }
    // Follow downward freely, resist pulling upward.
    d.dy = dy > 0 ? dy : dy * 0.16;
    if (panelRef.current) panelRef.current.style.transform = `translate3d(0, ${d.dy}px, 0)`;
    ref.current?.style.setProperty('--drag', String(Math.min(1, Math.max(0, d.dy / 300))));
  }

  function endGrab(e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) {
    const d = drag.current;
    if (!d.active || e.pointerId !== d.pointerId) return;
    d.active = false;
    const panel = panelRef.current;
    const dialog = ref.current;
    panel?.classList.remove('is-dragging');
    const reduce = prefersReducedMotion();
    const shouldClose = !cancelled && d.axis === 'v' && (d.dy > 96 || (d.vy > 0.55 && d.dy > 28));
    if (shouldClose) {
      closingRef.current = true;
      if (reduce || !panel) {
        onCloseRef.current();
        return;
      }
      const h = panel.offsetHeight;
      panel.style.transition = 'transform 0.24s cubic-bezier(0.32, 0.72, 0, 1)';
      panel.style.transform = `translate3d(0, ${h + 48}px, 0)`;
      dialog?.style.setProperty('--drag', '1');
      finishTimer.current = window.setTimeout(() => onCloseRef.current(), 240);
      return;
    }
    // Snap back: clearing the inline transform lets the base transition animate home.
    if (panel) panel.style.transform = '';
    dialog?.style.setProperty('--drag', '0');
  }

  return (
    <dialog
      ref={ref}
      className={`sheet ${className}${exiting ? ' is-closing' : ''}`.trim()}
      aria-labelledby={labelledBy}
      onCancel={(e) => {
        e.preventDefault();
        requestClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) requestClose();
      }}
    >
      <div className="sheet__panel" ref={panelRef}>
        <div
          className="sheet__grab-zone"
          aria-hidden="true"
          onPointerDown={onGrabDown}
          onPointerMove={onGrabMove}
          onPointerUp={(e) => endGrab(e, false)}
          onPointerCancel={(e) => endGrab(e, true)}
        >
          <span className="sheet__grab" />
        </div>
        <button type="button" className="icon-btn sheet__close" aria-label={closeLabel} onClick={requestClose}>
          <CloseIcon size={20} />
        </button>
        {children}
      </div>
    </dialog>
  );
}
