"use client";
import { useMemo, useState } from "react";
import { lt, type EntityTable, type LocalizedText } from "@campusnav/core";
import { errorMessage, getAdminSource, useAdmin } from "@/lib/admin";
import { Button, EmptyState } from "./ui";
import { inputCls } from "./Form";
import { Icon } from "./Icon";

type Row = Record<string, unknown> & { id: string; code?: string };
type Lang = "ckb" | "ar";

/** Fill in Kurdish and Arabic names for a whole list in one table, then save once. */
export function NamesSheet({ table, field, rows, title, onClose }: { table: EntityTable; field: string; rows: Row[]; title: string; onClose: () => void }) {
  const { bump, toast } = useAdmin();
  const [draft, setDraft] = useState<Record<string, Partial<Record<Lang, string>>>>({});
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameOf = (r: Row) => (r[field] ?? { en: "" }) as LocalizedText;
  // Decided from the saved data, so a row doesn't vanish while someone is typing in it.
  const shown = useMemo(
    () => rows.filter((r) => all || !(r[field] as LocalizedText | null)?.ckb || !(r[field] as LocalizedText | null)?.ar).sort((a, b) => lt(a[field] as LocalizedText, "en").localeCompare(lt(b[field] as LocalizedText, "en"))),
    [rows, all, field],
  );
  const changed = rows.filter((r) => {
    const d = draft[r.id];
    return d && (["ckb", "ar"] as const).some((l) => d[l] !== undefined && d[l]!.trim() !== (nameOf(r)[l] ?? ""));
  });
  const close = () => {
    if (changed.length && !window.confirm("Close without saving? Your changes will be lost.")) return;
    onClose();
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await getAdminSource().upsertMany(
        table,
        changed.map((r) => {
          const name = { ...nameOf(r) };
          for (const l of ["ckb", "ar"] as const) {
            const v = draft[r.id]?.[l];
            if (v === undefined) continue;
            if (v.trim()) name[l] = v.trim();
            else delete name[l];
          }
          return { ...r, [field]: name };
        }),
      );
      toast(`${changed.length} ${changed.length === 1 ? "name" : "names"} saved`);
      bump();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-40 bg-black/70 backdrop-blur-[2px] flex justify-end" role="dialog" aria-modal="true" aria-label={`Translate ${title.toLowerCase()}`} onKeyDown={(e) => e.key === "Escape" && close()}>
      <form className="cn-drawer w-full max-w-4xl h-full overflow-y-auto p-6 md:p-8 !pb-0" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="flex items-center justify-between mb-2">
          <h2 className="cn-display cn-display-md">Translate names</h2>
          <button type="button" autoFocus className="min-h-11 px-3" onClick={close} aria-label="Close"><Icon name="close" /></button>
        </div>
        <p className="text-sm text-muted mb-3">Students who use Kurdish or Arabic see these names. Where one is missing, they see the English name.</p>
        <label className="flex items-center gap-2 text-sm min-h-10 mb-2">
          <input type="checkbox" className="size-5 accent-[var(--cn-accent)]" checked={all} onChange={(e) => setAll(e.target.checked)} />
          Also show names that are already complete
        </label>
        {shown.length === 0 ? (
          <EmptyState title="Every name is translated." />
        ) : (
          <ul className="space-y-3 mb-4">
            {shown.map((r) => {
              const en = lt(nameOf(r), "en");
              return (
                <li key={r.id} className="grid gap-2 md:grid-cols-[1fr_1fr_1fr] md:items-center border-b border-line pb-3">
                  <span className="text-sm font-medium">{en}{r.code ? <span className="mono text-xs text-muted ms-2">{r.code}</span> : null}</span>
                  {(["ckb", "ar"] as const).map((l) => (
                    <input
                      key={l}
                      dir="rtl"
                      lang={l}
                      placeholder={l === "ckb" ? "کوردی" : "العربية"}
                      aria-label={`${l === "ckb" ? "Kurdish" : "Arabic"} name for ${en}`}
                      value={draft[r.id]?.[l] ?? nameOf(r)[l] ?? ""}
                      onChange={(e) => setDraft((d) => ({ ...d, [r.id]: { ...d[r.id], [l]: e.target.value } }))}
                      className={inputCls}
                    />
                  ))}
                </li>
              );
            })}
          </ul>
        )}
        {error ? <p role="alert" className="text-danger text-sm mb-4">{error}</p> : null}
        <div className="flex gap-2 sticky bottom-0 bg-bg pt-4 pb-6 md:pb-8 border-t border-line">
          <Button type="submit" variant="primary" disabled={busy || !changed.length}>{busy ? "Saving…" : changed.length ? `Save ${changed.length}` : "Save"}</Button>
          <Button onClick={close}>Cancel</Button>
        </div>
      </form>
    </div>
  );
}
