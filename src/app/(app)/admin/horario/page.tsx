import { requireAdmin } from "@/lib/auth/dal";
import { saveBusinessHoursAction } from "@/lib/admin/actions";
import { getBusinessHours } from "@/lib/sla/sla";
import { colombiaHolidays, WEEKDAY_LABEL } from "@/lib/sla/calendar";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card } from "@/components/ui";

export const metadata = { title: "Horario de atención · Helpdesk IT" };

const timeCls = "rounded-lg border border-slate-300 px-2 py-2 text-base sm:text-sm";
const fmtDay = new Intl.DateTimeFormat("es-CO", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export default async function BusinessHoursPage() {
  await requireAdmin();
  const cfg = await getBusinessHours();
  const year = new Date().getFullYear();
  const holidays = [year, year + 1].map((y) => ({ y, days: [...colombiaHolidays(y)].sort() }));
  const order = [1, 2, 3, 4, 5, 6, 0];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Horario de atención</h1>
        <p className="text-slate-600">El ANS de los tickets solo corre dentro de este horario (hora de Colombia).</p>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <ActionForm action={saveBusinessHoursAction}>
            <div className="space-y-2">
              {order.map((d) => {
                const day = cfg.days[d];
                return (
                  <div key={d} className="flex flex-wrap items-center gap-3">
                    <label className="flex w-32 items-center gap-2 text-sm font-medium">
                      <input type="checkbox" name={`on${d}`} defaultChecked={!!day} className="size-4" /> {WEEKDAY_LABEL[d]}
                    </label>
                    <input type="time" name={`start${d}`} defaultValue={day?.start ?? "08:00"} className={timeCls} aria-label={`Inicio ${WEEKDAY_LABEL[d]}`} />
                    <span className="text-sm text-slate-500">a</span>
                    <input type="time" name={`end${d}`} defaultValue={day?.end ?? "17:00"} className={timeCls} aria-label={`Fin ${WEEKDAY_LABEL[d]}`} />
                  </div>
                );
              })}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="colombiaHolidays" defaultChecked={cfg.colombiaHolidays} className="size-4" /> No contar los festivos de Colombia
            </label>
            <label className="block">
              <span className="text-sm font-medium text-slate-700">Otros días no hábiles (uno por línea, AAAA-MM-DD)</span>
              <textarea
                name="extraHolidays"
                rows={4}
                defaultValue={cfg.extraHolidays.join("\n")}
                placeholder={"2026-12-24\n2026-12-31"}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-base sm:text-sm"
              />
            </label>
            <SubmitButton>Guardar horario</SubmitButton>
          </ActionForm>
        </Card>
        <Card>
          <h2 className="font-semibold">Festivos de Colombia que se descuentan</h2>
          <p className="mt-1 text-xs text-slate-500">Calculados con la Ley Emiliani. Si el Gobierno agrega un festivo nuevo, inclúyalo en «Otros días no hábiles».</p>
          {holidays.map(({ y, days }) => (
            <div key={y} className="mt-3">
              <p className="text-sm font-medium">{y}</p>
              <p className="mt-1 text-sm text-slate-600">{days.map((d) => fmtDay.format(new Date(d))).join(" · ")}</p>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}
