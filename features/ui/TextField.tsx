import { cn } from "@/lib/ui";
import { forwardRef, type InputHTMLAttributes } from "react";

export const TextField = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string }
>(function TextField({ id, label, hint, error, className, ...props }, ref) {
  const descriptionId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className="space-y-2">
      <label className="block text-sm font-semibold text-white" htmlFor={id}>
        {label}
      </label>
      <input
        aria-describedby={[descriptionId, errorId].filter(Boolean).join(" ") || undefined}
        aria-invalid={Boolean(error)}
        className={cn(
          "block w-full rounded-control border-2 border-field-edge bg-field px-4 py-3.5 text-[1.05rem] placeholder:text-placeholder focus:border-focus focus:outline-none aria-invalid:border-danger",
          className,
        )}
        id={id}
        ref={ref}
        {...props}
      />
      {hint && (
        <p className="text-xs text-muted" id={descriptionId}>
          {hint}
        </p>
      )}
      {error && (
        <p className="text-sm font-medium text-danger" id={errorId} role="alert">
          {error}
        </p>
      )}
    </div>
  );
});
