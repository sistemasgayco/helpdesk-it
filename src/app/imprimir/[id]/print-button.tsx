"use client";
export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800">
      Imprimir / guardar PDF
    </button>
  );
}
