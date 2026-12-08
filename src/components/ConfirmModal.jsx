// src/components/ConfirmModal.jsx
// Custom dark-mode replacement for window.confirm / window.prompt / window.alert.
// Two modes:
//   confirm  - warning or trash icon, Cancel plus a destructive/primary action.
//   input    - pre-filled text field, Enter submits, Cancel plus Save.
// Escape and backdrop clicks dismiss. Focus is trapped inside the dialog and
// the primary control is autofocused. A loading spinner blocks double submits.

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, Pencil, Trash2, X } from "lucide-react";

const VARIANT_STYLES = {
  danger: "bg-red-600 hover:bg-red-500 focus-visible:ring-red-500",
  primary: "bg-violet-600 hover:bg-violet-500 focus-visible:ring-violet-500",
};

const ICON_STYLES = {
  danger: "bg-red-500/10 text-red-400 ring-1 ring-red-500/20",
  primary: "bg-violet-500/10 text-violet-400 ring-1 ring-violet-500/20",
};

export default function ConfirmModal({
  open = false,
  mode = "confirm",
  variant = "danger",
  title,
  message,
  icon,
  confirmLabel,
  cancelLabel = "Cancel",
  inputLabel,
  defaultValue = "",
  placeholder = "",
  maxLength = 100,
  loading = false,
  onConfirm,
  onClose,
}) {
  const [value, setValue] = useState(defaultValue);
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const confirmRef = useRef(null);

  const isInput = mode === "input";
  const accent = VARIANT_STYLES[variant] || VARIANT_STYLES.danger;

  // Reset the field whenever a new prompt opens.
  useEffect(() => {
    if (open) setValue(defaultValue);
  }, [open, defaultValue]);

  // Autofocus: the text field in input mode, the primary action otherwise.
  useEffect(() => {
    if (!open) return undefined;
    const timer = setTimeout(() => {
      if (isInput) inputRef.current?.focus();
      else confirmRef.current?.focus();
    }, 0);
    return () => clearTimeout(timer);
  }, [open, isInput]);

  // Escape closes and Tab cycles inside the dialog.
  useEffect(() => {
    if (!open) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        if (loading) return;
        event.stopPropagation();
        onClose?.();
        return;
      }
      if (event.key !== "Tab") return;

      const focusables = dialogRef.current?.querySelectorAll(
        'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (!focusables || focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, loading, onClose]);

  if (!open) return null;

  const Icon = icon || (isInput ? Pencil : variant === "danger" ? Trash2 : AlertTriangle);
  const disabled = loading || (isInput && !value.trim());

  const submit = () => {
    if (disabled) return;
    onConfirm?.(isInput ? value.trim() : undefined);
  };

  const handleBackdrop = (event) => {
    if (event.target !== event.currentTarget || loading) return;
    onClose?.();
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm"
      onMouseDown={handleBackdrop}
      aria-hidden="false"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
        className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/95 p-6 shadow-2xl backdrop-blur-md"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start gap-4">
          <span
            className={`flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl ${ICON_STYLES[variant] || ICON_STYLES.danger}`}
          >
            <Icon className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="confirm-modal-title" className="text-base font-semibold text-white">
              {title}
            </h2>
            {message && (
              <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{message}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="-mr-2 -mt-2 rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-50"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {isInput && (
          <div className="mt-5">
            {inputLabel && (
              <label
                htmlFor="confirm-modal-input"
                className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate-500"
              >
                {inputLabel}
              </label>
            )}
            <input
              id="confirm-modal-input"
              ref={inputRef}
              type="text"
              value={value}
              maxLength={maxLength}
              placeholder={placeholder}
              onChange={(event) => setValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  submit();
                }
              }}
              className="w-full rounded-xl border border-slate-700 bg-slate-800/80 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none transition-colors focus:border-violet-500 focus:ring-2 focus:ring-violet-500/30"
            />
          </div>
        )}

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="rounded-xl border border-slate-700 bg-slate-800/60 px-4 py-2 text-sm font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            ref={confirmRef}
            onClick={submit}
            disabled={disabled}
            className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-60 ${accent}`}
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {confirmLabel || (isInput ? "Save" : "Confirm")}
          </button>
        </div>
      </div>
    </div>
  );
}
