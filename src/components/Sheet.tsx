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

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'submit',
  'reset',
  'checkbox',
  'radio',
  'range',
  'file',
  'hidden',
  'color',
  'image',
]);

function isTextEntry(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement) || !el.isConnected) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName !== 'INPUT') return false;
  return !NON_TEXT_INPUT_TYPES.has((el as HTMLInputElement).type);
}

/**
 * Keep the focused input inside the visible part of the sheet's scroll area.
 * The soft keyboard shrinks that area (and iOS shifts the visual viewport), so
 * after every viewport change the field is nudged back above the keyboard,
 * leaving a little room for its label on top.
 */
function keepFocusedFieldVisible(dialog: HTMLDialogElement) {
  const active = document.activeElement;
  if (!isTextEntry(active) || !dialog.contains(active)) return;
  const scroller = active.closest<HTMLElement>('.sheet__scroll');
  if (!scroller) return;
  const box = scroller.getBoundingClientRect();
  if (box.height <= 0) return;
  const rect = active.getBoundingClientRect();
  const topGap = 32;
  const bottomGap = 16;
  if (rect.bottom + bottomGap > box.bottom) {
    scroller.scrollTop += rect.bottom + bottomGap - box.bottom;
  } else if (rect.top - topGap < box.top) {
    scroller.scrollTop -= box.top - (rect.top - topGap);
  }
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

  // Soft-keyboard adaptation. The sheet is pinned to the bottom of the layout
  // viewport; when the keyboard covers it (iOS Safari, older Android WebViews)
  // the visual viewport shrinks and we lift the sheet by the covered height and
  // cap its height to what is visible. Chrome Android with
  // interactive-widget=resizes-content already shrinks the layout viewport, so
  // the covered height stays 0 there and only the height cap applies.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const viewport = window.visualViewport;
    let frame = 0;
    let settle: number | null = null;

    const sync = () => {
      frame = 0;
      const layoutHeight = window.innerHeight;
      const visibleHeight = viewport ? viewport.height : layoutHeight;
      const visibleTop = viewport ? viewport.offsetTop : 0;
      const covered = Math.max(0, Math.round(layoutHeight - visibleHeight - visibleTop));
      const height = Math.max(0, Math.round(visibleHeight));
      dialog.style.setProperty('--vvh', `${height}px`);
      dialog.style.setProperty('--sheet-kb', `${covered}px`);
      dialog.classList.toggle('is-keyboard', covered > 80);
      keepFocusedFieldVisible(dialog);
    };
    const schedule = (settleDelay = 0) => {
      if (!frame) frame = window.requestAnimationFrame(sync);
      if (settleDelay > 0) {
        if (settle !== null) window.clearTimeout(settle);
        settle = window.setTimeout(() => {
          settle = null;
          sync();
        }, settleDelay);
      }
    };
    const onViewport = () => schedule();
    // The keyboard animates in after focus; re-check once it has settled.
    const onFocusIn = () => schedule(320);
    const onFocusOut = () => schedule(140);

    sync();
    viewport?.addEventListener('resize', onViewport);
    viewport?.addEventListener('scroll', onViewport);
    window.addEventListener('resize', onViewport);
    dialog.addEventListener('focusin', onFocusIn);
    dialog.addEventListener('focusout', onFocusOut);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      if (settle !== null) window.clearTimeout(settle);
      viewport?.removeEventListener('resize', onViewport);
      viewport?.removeEventListener('scroll', onViewport);
      window.removeEventListener('resize', onViewport);
      dialog.removeEventListener('focusin', onFocusIn);
      dialog.removeEventListener('focusout', onFocusOut);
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
