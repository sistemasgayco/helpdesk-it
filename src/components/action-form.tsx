"use client";

import { useActionState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Alert, Button } from "./ui";

type State = { error?: string; ok?: string } | undefined;

export function SubmitButton({ children, variant, className }: { children: ReactNode; variant?: "primary" | "secondary" | "danger"; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} variant={variant} className={className}>
      {pending ? "Procesando…" : children}
    </Button>
  );
}

/** Formulario que muestra el error u OK devuelto por la Server Action. */
export function ActionForm({
  action,
  children,
  className = "space-y-4",
}: {
  action: (prev: State, fd: FormData) => Promise<State>;
  children: ReactNode;
  className?: string;
}) {
  const [state, formAction] = useActionState(action, undefined);
  return (
    <form action={formAction} className={className}>
      {state?.error && <Alert>{state.error}</Alert>}
      {state?.ok && <Alert kind="success">{state.ok}</Alert>}
      {children}
    </form>
  );
}
