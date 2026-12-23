"use client";
import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ZodType } from "zod";
import { lt, normalizeSearch, type Building, type Campus, type EntityTable, type LocalizedText, type OpeningHours, type Permission } from "@campusnav/core";
import { errorMessage, getAdminSource, newId, useAdmin, useTable } from "@/lib/admin";
import { Badge, Button, EmptyState, ErrorState, PageTitle, Spinner } from "./ui";
import { Field, LocalizedInput, OfficeHoursInput, inputCls } from "./Form";
import { CampusCanvas, type Rect } from "./CampusCanvas";
import { HoursInput, IdentityInput } from "./BuildingIdentity";
import { Icon } from "./Icon";
import { NamesSheet } from "./NamesSheet";

export type FieldDef =
  | { key: string; label: string; type: "text" | "email" | "url"; required?: boolean; hint?: string }
  | { key: string; label: string; type: "localized"; required?: boolean; multiline?: boolean }
  | { key: string; label: string; type: "number"; step?: number; hint?: string }
  | { key: string; label: string; type: "boolean" }
  | { key: string; label: string; type: "select"; options: { value: string; label: string }[]; nullable?: boolean }
  | { key: string; label: string; type: "relation"; table: EntityTable; display: (row: Record<string, unknown>) => string; nullable?: boolean; filter?: (row: Record<string, unknown>, form: Record<string, unknown>) => boolean }
  | { key: string; label: string; type: "date" | "time" | "datetime" }
  | { key: string; label: string; type: "officeHours" }
  | { key: string; label: string; type: "rect" }
  | { key: string; label: string; type: "identity" }
  | { key: string; label: string; type: "hours" };

export interface EntityConfig<T extends { id: string }> {
  table: EntityTable;
  title: string;
  singular: string;
  permission: Permission;
  schema: ZodType;
  fields: FieldDef[];
  /** `value` makes the column sortable. */
  columns: { label: string; render: (row: T, rel: RelLookup) => ReactNode; value?: (row: T, rel: RelLookup) => string | number }[];
  /** Quick filters shown as chips with counts; `?show=<key>` opens the page on one. */
  filters?: { key: string; label: string; test: (row: T) => boolean }[];
  /** Fields that can be set on many selected records at once. */
  bulk?: { label: string; field: FieldDef; keys?: string[]; initial?: Record<string, unknown> }[];
  /** Localized field that the "Translate names" sheet edits. */
  translate?: "name" | "fullName" | "title";
  searchText: (row: T) => string;
  defaults: (universityId: string) => Partial<T>;
  sort?: (a: T, b: T) => number;
  intro?: ReactNode;
  /** Extra validation (e.g. conflicts); return error message to block save. */
  beforeSave?: (row: T, all: T[]) => string | null;
}

export type RelLookup = (table: EntityTable, id: string | null | undefined) => Record<string, unknown> | undefined;

function RelationOptions({ field, form }: { field: Extract<FieldDef, { type: "relation" }>; form: Record<string, unknown> }) {
  const { rows } = useTable<Record<string, unknown>>(field.table);
  return (
    <>
      {(rows ?? [])
        .filter((r) => !field.filter || field.filter(r, form))
        .map((r) => (
          <option key={r.id as string} value={r.id as string}>
            {field.display(r)}
          </option>
        ))}
    </>
  );
}

function useRelations(tables: EntityTable[]): RelLookup {
  // Load each related table once for list rendering.
  const a = useTable<Record<string, unknown>>(tables[0] ?? "buildings");
  const b = useTable<Record<string, unknown>>(tables[1] ?? "buildings");
  const c = useTable<Record<string, unknown>>(tables[2] ?? "buildings");
  const d = useTable<Record<string, unknown>>(tables[3] ?? "buildings");
  return useMemo(() => {
    const maps = new Map<EntityTable, Map<string, Record<string, unknown>>>();
    [a, b, c, d].forEach((res, i) => {
      const t = tables[i];
      if (t && res.rows) maps.set(t, new Map(res.rows.map((r) => [r.id as string, r])));
    });
    return (table, id) => (id ? maps.get(table)?.get(id) : undefined);
  }, [a, b, c, d, tables]);
}

type PageProps<T extends { id: string }> = { config: EntityConfig<T>; relations?: EntityTable[] };

export function EntityPage<T extends { id: string; universityId: string }>(props: PageProps<T>) {
  return (
    <Suspense fallback={<Spinner label="Loading…" />}>
      <EntityList {...props} />
    </Suspense>
  );
}

const NO_RELATIONS: EntityTable[] = [];

function EntityList<T extends { id: string; universityId: string }>({ config, relations = NO_RELATIONS }: PageProps<T>) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const { universityId, can, bump, toast } = useAdmin();
  const { rows, error } = useTable<T>(config.table);
  const rel = useRelations(relations);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Record<string, unknown> | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [bulk, setBulk] = useState<number | null>(null);
  const [names, setNames] = useState(false);
  const [sort, setSort] = useState<{ col: number; dir: 1 | -1 } | null>(null);
  const opened = useRef("");
  const allowed = can(config.permission);
  const show = config.filters?.find((f) => f.key === params.get("show"));
  const setShow = (key: string | null) => router.replace(key ? `${path}?show=${key}` : path, { scroll: false });

  // A search result or dashboard link opens the record: /buildings?edit=<id>, /buildings?names=1
  const editId = params.get("edit");
  const wantNames = params.get("names");
  useEffect(() => {
    if (!rows || !allowed) return;
    const row = editId ? rows.find((r) => r.id === editId) : undefined;
    if (row) {
      setErrors({});
      setEditing(structuredClone(row) as unknown as Record<string, unknown>);
      opened.current = JSON.stringify(row);
    }
    if (wantNames) setNames(true);
    if (editId || wantNames) router.replace(path, { scroll: false });
  }, [rows, allowed, editId, wantNames, router, path]);

  useEffect(() => setSelected(new Set()), [universityId]);

  const list = useMemo(() => {
    let r = rows ?? [];
    if (show) r = r.filter(show.test);
    if (q.trim()) {
      const nq = normalizeSearch(q);
      r = r.filter((x) => normalizeSearch(config.searchText(x)).includes(nq));
    }
    const col = sort ? config.columns[sort.col] : undefined;
    if (sort && col?.value) {
      const val = col.value;
      return [...r].sort((a, b) => {
        const x = val(a, rel);
        const y = val(b, rel);
        return sort.dir * (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true }));
      });
    }
    return config.sort ? [...r].sort(config.sort) : r;
  }, [rows, q, config, show, sort, rel]);

  // Only ever act on records the person can see right now.
  const picked = list.filter((r) => selected.has(r.id));

  if (!universityId) return null;

  const open = (row: Record<string, unknown>) => {
    setErrors({});
    opened.current = JSON.stringify(row);
    setEditing(row);
  };
  const close = () => {
    if (editing && JSON.stringify(editing) !== opened.current && !window.confirm("Close without saving? Your changes will be lost.")) return;
    setEditing(null);
  };

  const save = async (another = false) => {
    if (!editing) return;
    const parsed = config.schema.safeParse(editing);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const i of parsed.error.issues) errs[String(i.path[0] ?? "_")] = i.message === "required" || /received undefined|received null/.test(i.message) ? "Required" : i.message.replace(/_/g, " ");
      setErrors(errs);
      return;
    }
    const extra = config.beforeSave?.(parsed.data as T, rows ?? []);
    if (extra) {
      setErrors({ _: extra });
      return;
    }
    setBusy(true);
    try {
      await getAdminSource().upsert(config.table, parsed.data as T);
      toast(`${config.singular} saved`);
      if (another) {
        // Keep where the record belongs (building, floor, department…) so a list can be typed in quickly.
        const keep = Object.fromEntries(config.fields.filter((f) => f.type === "relation" && f.key !== "entranceNodeId").map((f) => [f.key, editing[f.key]]));
        open({ id: newId(), universityId, ...config.defaults(universityId), ...keep });
        document.getElementById(`f-${config.fields.find((f) => f.type === "text" || f.type === "localized")?.key}`)?.focus();
      } else setEditing(null);
      bump();
    } catch (e) {
      setErrors({ _: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (row: T) => {
    if (!window.confirm(`Delete ${rowName(row) ? `“${rowName(row)}”` : `this ${config.singular.toLowerCase()}`}? It will be hidden from students.`)) return;
    try {
      await getAdminSource().remove(config.table, row.id);
      toast(`${config.singular} deleted`);
      bump();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };

  const set = (k: string, v: unknown) => setEditing((f) => ({ ...f!, [k]: v }));

  return (
    <div>
      <PageTitle
        eyebrow={`${rows?.length ?? "…"} records`}
        actions={
          allowed ? (
            <div className="flex flex-wrap gap-2">
              {config.translate && rows?.length ? <Button onClick={() => setNames(true)}>Translate names</Button> : null}
              <Button variant="primary" onClick={() => open({ id: newId(), universityId, ...config.defaults(universityId) })}>
                + New {config.singular.toLowerCase()}
              </Button>
            </div>
          ) : null
        }
      >
        {config.title}
      </PageTitle>
      {config.intro ? <div className="mb-4 text-sm text-muted">{config.intro}</div> : null}
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${config.title.toLowerCase()}`} aria-label={`Search ${config.title}`} className={`${inputCls} mb-4 max-w-md`} />
      {config.filters && rows?.length ? (
        <div className="flex flex-wrap gap-2 mb-4" role="group" aria-label="Filter">
          <button type="button" className="cn-chip !min-h-9" aria-pressed={!show} onClick={() => setShow(null)}>All ({rows.length})</button>
          {config.filters.map((f) => {
            const n = rows.filter(f.test).length;
            return n || show?.key === f.key ? (
              <button key={f.key} type="button" className="cn-chip !min-h-9" aria-pressed={show?.key === f.key} onClick={() => setShow(show?.key === f.key ? null : f.key)}>{f.label} ({n})</button>
            ) : null;
          })}
        </div>
      ) : null}
      {config.bulk && allowed && picked.length ? (
        <div className="cn-panel fixed inset-x-3 bottom-3 z-30 shadow-lg sm:static sm:sticky sm:top-20 sm:z-20 sm:shadow-none sm:mb-3 flex flex-wrap items-center gap-2 !border-[var(--cn-accent)] p-3" role="region" aria-label="Selected records">
          <span className="text-sm font-semibold me-2" role="status">{picked.length} selected</span>
          {config.bulk.map((x, i) => (
            <Button key={x.label} className="!min-h-9 text-sm" onClick={() => setBulk(i)}>{x.label}</Button>
          ))}
          <button type="button" className="ms-auto text-sm underline" onClick={() => setSelected(new Set())}>Clear</button>
        </div>
      ) : null}
      {error ? (
        <ErrorState title="Could not load records" body={errorMessage(error)} />
      ) : rows === null ? (
        <Spinner label="Loading…" />
      ) : list.length === 0 ? (
        <EmptyState title={q || show ? "No matches." : `No ${config.title.toLowerCase()} yet.`} />
      ) : (
        <div className="cn-tablewrap">
          <table className="cn-table cn-table-cards">
            <thead>
              <tr>
                {config.bulk && allowed ? (
                  <th className="w-1">
                    <input
                      type="checkbox"
                      className="size-5 align-middle accent-[var(--cn-accent)]"
                      aria-label="Select all shown"
                      checked={picked.length === list.length}
                      ref={(el) => { if (el) el.indeterminate = picked.length > 0 && picked.length < list.length; }}
                      onChange={(e) => setSelected(new Set(e.target.checked ? list.map((r) => r.id) : []))}
                    />
                  </th>
                ) : null}
                {config.columns.map((c, i) => (
                  <th key={c.label} aria-sort={sort?.col === i ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>
                    {c.value ? (
                      <button type="button" className="uppercase tracking-[inherit] hover:text-fg" onClick={() => setSort((v) => (v?.col !== i ? { col: i, dir: 1 } : v.dir === 1 ? { col: i, dir: -1 } : null))}>
                        {c.label} <span aria-hidden>{sort?.col === i ? (sort.dir === 1 ? "↑" : "↓") : "↕"}</span>
                      </button>
                    ) : c.label}
                  </th>
                ))}
                <th className="border-b border-line w-1" />
              </tr>
            </thead>
            <tbody>
              {list.map((row) => (
                <tr key={row.id} aria-selected={config.bulk && allowed ? selected.has(row.id) : undefined}>
                  {config.bulk && allowed ? (
                    <td className="cn-cell-check">
                      <input
                        type="checkbox"
                        className="size-5 align-middle accent-[var(--cn-accent)]"
                        aria-label={`Select ${rowName(row)}`}
                        checked={selected.has(row.id)}
                        onChange={(e) => setSelected((cur) => { const next = new Set(cur); if (e.target.checked) next.add(row.id); else next.delete(row.id); return next; })}
                      />
                    </td>
                  ) : null}
                  {config.columns.map((c) => (
                    <td key={c.label} data-label={c.label} className="px-3 py-2 align-top">{c.render(row, rel)}</td>
                  ))}
                  <td className="px-3 py-2 whitespace-nowrap text-end">
                    {allowed ? (
                      <>
                        <button className="underline me-3" aria-label={`Edit ${rowName(row)}`} onClick={() => open(structuredClone(row) as unknown as Record<string, unknown>)}>Edit</button>
                        <button className="underline text-danger" onClick={() => void remove(row)}>Delete</button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing ? (
        <div className="fixed inset-0 z-40 bg-black/70 backdrop-blur-[2px] flex justify-end" role="dialog" aria-modal="true" aria-label={`Edit ${config.singular}`} onKeyDown={(e) => e.key === "Escape" && close()}>
          <form
            className="cn-drawer w-full max-w-xl h-full overflow-y-auto p-6 md:p-8 !pb-0"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <div className="flex items-center justify-between mb-6">
              <h2 className="cn-display cn-display-md">{(rows ?? []).some((r) => r.id === editing.id) ? "Edit" : "New"} {config.singular.toLowerCase()}</h2>
              <button type="button" autoFocus className="min-h-11 px-3" onClick={close} aria-label="Close"><Icon name="close" /></button>
            </div>
            {config.fields.map((f) => (
              <FieldInput key={f.key} f={f} form={editing} set={set} error={errors[f.key]} />
            ))}
            {errors._ ? <p role="alert" className="text-danger text-sm mb-4 whitespace-pre-line">{errors._}</p> : null}
            <div className="flex gap-2 sticky bottom-0 bg-bg pt-4 pb-6 md:pb-8 border-t border-line">
              <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
              {!(rows ?? []).some((r) => r.id === editing.id) ? <Button disabled={busy} onClick={() => void save(true)}>Save and add another</Button> : null}
              <Button onClick={close}>Cancel</Button>
            </div>
          </form>
        </div>
      ) : null}
      {names && config.translate && rows ? <NamesSheet table={config.table} field={config.translate} rows={rows as never} title={config.title} onClose={() => setNames(false)} /> : null}
      {bulk != null && config.bulk?.[bulk] ? <BulkPanel config={config} index={bulk} rows={picked} onClose={(done) => { setBulk(null); if (done) setSelected(new Set()); }} /> : null}
    </div>
  );
}

function rowName(row: unknown): string {
  const r = row as { name?: LocalizedText; fullName?: LocalizedText; title?: LocalizedText; code?: string; date?: string };
  return lt(r.fullName ?? r.name ?? r.title, "en") || r.code || r.date || "";
}

/** Set one field on every selected record. Nothing else on the records changes. */
function BulkPanel<T extends { id: string }>({ config, index, rows, onClose }: { config: EntityConfig<T>; index: number; rows: T[]; onClose: (done: boolean) => void }) {
  const { bump, toast } = useAdmin();
  const { field, label, keys = [field.key], initial = {} } = config.bulk![index]!;
  const [form, setForm] = useState<Record<string, unknown>>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const apply = async () => {
    const patch = Object.fromEntries(keys.map((k) => [k, form[k] ?? null]));
    const next = rows.map((r) => ({ ...r, ...patch }));
    const bad = next.map((r) => config.schema.safeParse(r)).find((x) => !x.success);
    if (bad?.error) return setError(bad.error.issues[0]?.message.replace(/_/g, " ") ?? "Check the value.");
    setBusy(true);
    try {
      await getAdminSource().upsertMany(config.table, next);
      toast(`${rows.length} ${rows.length === 1 ? config.singular.toLowerCase() : config.title.toLowerCase()} updated`);
      bump();
      onClose(true);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-40 bg-black/70 backdrop-blur-[2px] flex justify-end" role="dialog" aria-modal="true" aria-label={label} onKeyDown={(e) => e.key === "Escape" && onClose(false)}>
      <form className="cn-drawer w-full max-w-xl h-full overflow-y-auto p-6 md:p-8 !pb-0" onSubmit={(e) => { e.preventDefault(); void apply(); }}>
        <div className="flex items-center justify-between mb-2">
          <h2 className="cn-display cn-display-md">{label}</h2>
          <button type="button" autoFocus className="min-h-11 px-3" onClick={() => onClose(false)} aria-label="Close"><Icon name="close" /></button>
        </div>
        <p className="text-sm text-muted mb-5">
          Replaces the current value on {rows.length} selected: {rows.slice(0, 4).map(rowName).join(", ")}{rows.length > 4 ? ` and ${rows.length - 4} more` : ""}.
        </p>
        <FieldInput f={field} form={form} set={(k, v) => setForm((f) => ({ ...f, [k]: v }))} />
        {error ? <p role="alert" className="text-danger text-sm mb-4">{error}</p> : null}
        <div className="flex gap-2 sticky bottom-0 bg-bg pt-4 pb-6 md:pb-8 border-t border-line">
          <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : `Apply to ${rows.length}`}</Button>
          <Button onClick={() => onClose(false)}>Cancel</Button>
        </div>
      </form>
    </div>
  );
}

function FieldInput({ f, form, set, error }: { f: FieldDef; form: Record<string, unknown>; set: (k: string, v: unknown) => void; error?: string }) {
  const id = `f-${f.key}`;
  const v = form[f.key];
  switch (f.type) {
    case "localized":
      return (
        <Field label={`${f.label}${f.required ? " *" : ""}`} error={error} htmlFor={id} hint="English is required; Sorani and Arabic are shown to users of those languages.">
          <LocalizedInput id={id} value={v as LocalizedText} onChange={(x) => set(f.key, x)} invalid={!!error} multiline={f.multiline} />
        </Field>
      );
    case "text":
    case "email":
    case "url":
      return (
        <Field label={`${f.label}${f.required ? " *" : ""}`} error={error} htmlFor={id} hint={f.hint}>
          <input id={id} type={f.type} value={(v as string) ?? ""} onChange={(e) => set(f.key, e.target.value || (f.required ? "" : null))} aria-invalid={!!error} className={inputCls} />
        </Field>
      );
    case "number":
      return (
        <Field label={f.label} error={error} htmlFor={id} hint={f.hint}>
          <input id={id} type="number" step={f.step ?? 1} value={v == null ? "" : String(v)} onChange={(e) => set(f.key, e.target.value === "" ? null : Number(e.target.value))} aria-invalid={!!error} className={inputCls} />
        </Field>
      );
    case "boolean":
      return (
        <label className="flex items-center gap-2 mb-4 text-sm min-h-10">
          <input type="checkbox" checked={!!v} onChange={(e) => set(f.key, e.target.checked)} className="size-5 accent-[var(--cn-accent)]" />
          {f.label}
        </label>
      );
    case "select":
      return (
        <Field label={f.label} error={error} htmlFor={id}>
          <select id={id} value={(v as string) ?? ""} onChange={(e) => set(f.key, e.target.value === "" ? null : isNaN(Number(e.target.value)) || f.options.every((o) => isNaN(Number(o.value))) ? e.target.value : Number(e.target.value))} className={inputCls}>
            {f.nullable ? <option value="">—</option> : null}
            {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
      );
    case "relation":
      return (
        <Field label={f.label} error={error} htmlFor={id}>
          <select id={id} value={(v as string) ?? ""} onChange={(e) => set(f.key, e.target.value || null)} aria-invalid={!!error} className={inputCls}>
            <option value="">{f.nullable ? "—" : "Select…"}</option>
            <RelationOptions field={f} form={form} />
          </select>
        </Field>
      );
    case "date":
    case "time":
      return (
        <Field label={f.label} error={error} htmlFor={id}>
          <input id={id} type={f.type} value={(v as string) ?? ""} onChange={(e) => set(f.key, e.target.value || null)} aria-invalid={!!error} className={inputCls} />
        </Field>
      );
    case "datetime":
      return (
        <Field label={f.label} error={error} htmlFor={id} hint="Leave empty for no expiry.">
          <input id={id} type="datetime-local" value={v ? new Date(v as string).toISOString().slice(0, 16) : ""} onChange={(e) => set(f.key, e.target.value ? new Date(e.target.value).toISOString() : null)} className={inputCls} />
        </Field>
      );
    case "officeHours":
      return (
        <Field label={f.label} error={error}>
          <OfficeHoursInput value={(v as never) ?? []} onChange={(x) => set(f.key, x)} />
        </Field>
      );
    case "identity":
      return (
        <Field label={f.label} error={error}>
          <IdentityInput form={form} set={set} />
        </Field>
      );
    case "hours":
      return (
        <Field label={f.label} error={error}>
          <HoursInput value={(v as OpeningHours | null) ?? null} onChange={(x) => set(f.key, x)} />
        </Field>
      );
    case "rect":
      return (
        <Field label={f.label} error={error} hint="Draw where this building is on the campus map. You can also place all buildings at once on the Campus map page.">
          <FootprintPicker form={form} value={(v as Rect | null) ?? null} onChange={(r) => set(f.key, r)} />
        </Field>
      );
  }
}

export function L({ v }: { v: unknown }) {
  return <>{lt(v as LocalizedText, "en")}</>;
}

export function StatusBadge({ status }: { status: string }) {
  return status === "demo" ? <Badge tone="warn">demo</Badge> : status === "verified" ? <Badge tone="accent">verified</Badge> : <Badge>unverified</Badge>;
}

/** Building footprint picker: the campus picture with other buildings, draw/move/resize this one. */
function FootprintPicker({ form, value, onChange }: { form: Record<string, unknown>; value: Rect | null; onChange: (r: Rect | null) => void }) {
  const { rows: campuses } = useTable<Campus>("campuses");
  const { rows: buildings } = useTable<Building>("buildings");
  const [draw, setDraw] = useState(!value);
  const campus = campuses?.find((c) => c.id === form.campusId);
  if (!form.campusId) return <p className="text-sm text-muted">Choose the campus first.</p>;
  if (!campus) return <Spinner label="Loading map…" />;
  const id = String(form.id);
  const others = (buildings ?? []).filter((b) => b.campusId === campus.id && b.id !== id);
  return (
    <div className="space-y-2">
      <CampusCanvas
        width={campus.overviewWidth ?? 1000}
        height={campus.overviewHeight ?? 700}
        imageUrl={campus.overviewImageUrl}
        buildings={[...others.map((b) => ({ id: b.id, code: b.code, name: lt(b.name, "en"), overview: b.overview ?? null })), { id, code: String(form.code || "NEW"), name: "", overview: value }]}
        selectedId={id}
        onSelect={() => {}}
        onChange={(_, r) => onChange(r)}
        drawMode={draw}
        onDrawDone={() => setDraw(false)}
        height_="320px"
      />
      <div className="flex flex-wrap gap-2 items-center text-xs">
        <Button className="!min-h-9" variant={draw ? "primary" : "secondary"} aria-pressed={draw} onClick={() => setDraw(!draw)}>
          {value ? "Redraw" : "Draw footprint"}
        </Button>
        {value ? <Button className="!min-h-9" variant="danger" onClick={() => onChange(null)}>Remove from map</Button> : null}
        <span className="text-muted">{draw ? "Drag on the map to outline the building." : value ? "Drag to move · handles to resize" : "Not on the campus map"}</span>
      </div>
    </div>
  );
}
