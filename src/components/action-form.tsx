"use client";

import { createContext, startTransition, useActionState, useContext, useEffect, useRef, type FormEvent, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Alert, Button } from "./ui";

type State = { error?: string; ok?: string } | undefined;

const PendingContext = createContext<boolean | null>(null);

export function SubmitButton({ children, variant, className }: { children: ReactNode; variant?: "primary" | "secondary" | "danger"; className?: string }) {
  const status = useFormStatus();
  const pending = useContext(PendingContext) ?? status.pending;
  return (
    <Button type="submit" disabled={pending} variant={variant} className={className}>
      {pending ? "Procesando…" : children}
    </Button>
  );
}

/**
 * Formulario que muestra el error u OK devuelto por la Server Action.
 * Si hay error conserva lo escrito (React borraría el formulario al enviarlo);
 * si sale bien, lo limpia.
 */
export function ActionForm({
  action,
  children,
  className = "space-y-4",
}: {
  action: (prev: State, fd: FormData) => Promise<State>;
  children: ReactNode;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state?.ok) ref.current?.reset();
  }, [state]);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const fd = new FormData(e.currentTarget, submitter);
    startTransition(() => formAction(fd));
  }

  return (
    <PendingContext.Provider value={pending}>
      <form ref={ref} action={formAction} onSubmit={onSubmit} className={className}>
        {state?.error && <Alert>{state.error}</Alert>}
        {state?.ok && <Alert kind="success">{state.ok}</Alert>}
        {children}
      </form>
    </PendingContext.Provider>
  );
}
