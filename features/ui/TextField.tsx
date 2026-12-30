import { forwardRef, type InputHTMLAttributes } from "react";

export const TextField = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string }
>(function TextField({ id, label, hint, error, ...props }, ref) {
  const descriptionId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className="space-y-2">
      <label className="block text-sm font-semibold text-zinc-900" htmlFor={id}>
        {label}
      </label>
      <input
        aria-describedby={[descriptionId, errorId].filter(Boolean).join(" ") || undefined}
        aria-invalid={Boolean(error)}
        className="min-h-11 w-full rounded-lg border border-black/15 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100 motion-reduce:transition-none"
        id={id}
        ref={ref}
        {...props}
      />
      {hint && (
        <p className="text-xs text-zinc-500" id={descriptionId}>
          {hint}
        </p>
      )}
      {error && (
        <p className="text-sm font-medium text-red-700" id={errorId} role="alert">
          {error}
        </p>
      )}
    </div>
  );
});
