import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/dal";
import { ackRecoveryCodesAction } from "@/lib/auth/actions";
import { decrypt } from "@/lib/auth/crypto";
import { AuthShell, Alert, Button } from "@/components/ui";

export const metadata = { title: "Códigos de recuperación · Helpdesk IT" };

export default async function RecoveryCodesPage() {
  const s = await requireUser({ allowMustChangePassword: true });
  if (!s.recoveryCodesEnc) redirect("/panel");
  const codes = JSON.parse(decrypt(s.recoveryCodesEnc)) as string[];

  return (
    <AuthShell title="Guarde sus códigos de recuperación" subtitle="Cada código sirve una sola vez si pierde acceso a su app autenticadora.">
      <Alert kind="info">No volverá a verlos. Guárdelos en un lugar seguro, por ejemplo un gestor de contraseñas o impresos.</Alert>
      <ul className="my-5 grid grid-cols-2 gap-2 font-mono text-sm">
        {codes.map((c) => (
          <li key={c} className="rounded bg-slate-100 px-3 py-2 text-center">{c}</li>
        ))}
      </ul>
      <form action={ackRecoveryCodesAction}>
        <Button type="submit" className="w-full">Ya los guardé, continuar</Button>
      </form>
    </AuthShell>
  );
}
