import { Field } from "./ui";

export function PasswordFields() {
  return (
    <>
      <Field label="Contraseña actual" name="current" type="password" autoComplete="current-password" required maxLength={128} />
      <Field
        label="Nueva contraseña"
        name="next"
        type="password"
        autoComplete="new-password"
        required
        minLength={12}
        maxLength={128}
        hint="Mínimo 12 caracteres y tres de estos: minúsculas, mayúsculas, números y símbolos."
      />
      <Field label="Confirmar nueva contraseña" name="confirm" type="password" autoComplete="new-password" required minLength={12} maxLength={128} />
    </>
  );
}
