import React, { useEffect, useId, useRef } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(', ');

// Track open dialogs so Escape only dismisses the topmost layer and body scroll
// stays locked until the final stacked dialog closes.
const openModalStack = [];
let previousBodyOverflow = '';

const isElementVisible = (el) => {
  if (!el || typeof el.getClientRects !== 'function') return false;
  return el.getClientRects().length > 0;
};

export const ModalDialog = ({
  isOpen = true,
  onClose,
  ariaLabel,
  ariaLabelledBy,
  variant = 'modal', // 'modal' | 'drawer'
  elevated = false,
  closeOnBackdrop = true,
  closeOnEscape = true,
  overlayClassName = '',
  contentClassName = '',
  overlayStyle,
  contentStyle,
  children
}) => {
  const modalId = useId();
  const contentRef = useRef(null);
  const previousFocusRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return undefined;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (openModalStack.length === 0) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    openModalStack.push(modalId);

    const dialogEl = contentRef.current;
    // Focus inside the dialog only if focus is not already inside (preserving input autoFocus).
    const frameId = requestAnimationFrame(() => {
      if (!dialogEl) return;
      if (dialogEl.contains(document.activeElement)) return;
      const focusables = Array.from(dialogEl.querySelectorAll(FOCUSABLE_SELECTOR)).filter(isElementVisible);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        dialogEl.focus();
      }
    });

    const handleKeyDown = (e) => {
      const topModalId = openModalStack[openModalStack.length - 1];
      if (topModalId !== modalId) return;

      if (e.key === 'Escape' && closeOnEscape) {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current?.();
        return;
      }

      if (e.key === 'Tab' && dialogEl) {
        const focusables = Array.from(dialogEl.querySelectorAll(FOCUSABLE_SELECTOR)).filter(isElementVisible);
        if (focusables.length === 0) {
          e.preventDefault();
          dialogEl.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;

        if (e.shiftKey) {
          if (active === first || active === dialogEl || !dialogEl.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (active === last || !dialogEl.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      cancelAnimationFrame(frameId);
      document.removeEventListener('keydown', handleKeyDown, true);

      const idx = openModalStack.lastIndexOf(modalId);
      if (idx !== -1) openModalStack.splice(idx, 1);

      if (openModalStack.length === 0) {
        document.body.style.overflow = previousBodyOverflow;
      }

      const prev = previousFocusRef.current;
      if (prev && prev.isConnected && typeof prev.focus === 'function') {
        try {
          prev.focus();
        } catch {
          // Ignore focus errors if trigger detached
        }
      }
    };
  }, [isOpen, modalId, closeOnEscape]);

  if (!isOpen) return null;

  const baseOverlayClass =
    variant === 'drawer'
      ? 'candidate-drawer-overlay'
      : `modal-overlay${elevated ? ' modal-overlay-top' : ''}`;
  const baseContentClass =
    variant === 'drawer' ? 'candidate-drawer' : 'modal-content';

  return (
    <div
      className={`${baseOverlayClass} ${overlayClassName}`.trim()}
      style={overlayStyle}
      onClick={() => {
        if (closeOnBackdrop) onCloseRef.current?.();
      }}
    >
      <div
        ref={contentRef}
        className={`${baseContentClass} ${contentClassName}`.trim()}
        style={contentStyle}
        role="dialog"
        aria-modal="true"
        aria-labelledby={ariaLabelledBy || undefined}
        aria-label={!ariaLabelledBy ? ariaLabel : undefined}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
};
