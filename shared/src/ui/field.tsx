"use client";

import { Label } from "radix-ui";
import { useId } from "react";

interface ControlProps {
  id: string;
  "aria-invalid": boolean;
  "aria-describedby": string | undefined;
}

/** Label, hint and error wired to one control for screen readers. */
export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (props: ControlProps) => React.ReactNode }) {
  const id = useId();
  const message = error ?? hint;
  return (
    <div className="grid gap-1.5">
      <Label.Root htmlFor={id} className="text-sm font-medium">{label}</Label.Root>
      {children({ id, "aria-invalid": !!error, "aria-describedby": message ? `${id}-message` : undefined })}
      {message && <p id={`${id}-message`} className={error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{message}</p>}
    </div>
  );
}
