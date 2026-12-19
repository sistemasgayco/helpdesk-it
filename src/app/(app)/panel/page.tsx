import { requireCompany, ROLE_LABEL } from "@/lib/auth/dal";
import { Alert, Card } from "@/components/ui";

export const metadata = { title: "Panel · Helpdesk IT" };

const MODULES = {
  USUARIO: ["Crear y seguir mis tickets", "Ver los equipos asignados a mí", "Solicitar compras"],
  TECNICO: ["Atender tickets asignados", "Gestionar el inventario tecnológico", "Revisar solicitudes de compra"],
  ADMINISTRADOR: ["Gestionar empresas, usuarios y roles", "Aprobar compras", "Ver la auditoría de seguridad", "Configurar categorías de tickets"],
} as const;

export default async function PanelPage(props: PageProps<"/panel">) {
  const ctx = await requireCompany();
  const sp = await props.searchParams;
  return (
    <div className="space-y-6">
      {sp["sin-permiso"] && <Alert>No tiene permiso para ver esa sección con su rol en {ctx.company.name}.</Alert>}
      <div>
        <h1 className="text-2xl font-bold">Hola, {ctx.user.name}</h1>
        <p className="mt-1 text-slate-600">
          Está trabajando en <strong>{ctx.company.name}</strong> con el rol <strong>{ROLE_LABEL[ctx.role]}</strong>.
        </p>
        {ctx.role !== "USUARIO" && (
          <p className="mt-1 text-sm text-slate-500">Como personal de TI tiene acceso a todas las empresas; cambie de empresa con el botón de arriba.</p>
        )}
      </div>
      <Card>
        <h2 className="font-semibold">Lo que podrá hacer aquí</h2>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-700">
          {MODULES[ctx.role].map((m) => <li key={m}>{m}</li>)}
        </ul>
        <p className="mt-4 text-xs text-slate-500">Los módulos de tickets, inventario y compras se agregan en las siguientes etapas.</p>
      </Card>
    </div>
  );
}
