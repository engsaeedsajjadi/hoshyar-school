"use client";
/** Small set of components in the style of shadcn/ui: Radix behaviour, Tailwind looks, owned by this project. */
import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { AlertTriangle, CheckCircle2, Info, Loader2, X } from "lucide-react";
import { Dialog as D, Progress as P, Slot, Switch as S, Tabs as T, Tooltip as Tip } from "radix-ui";
import { cn, fa } from "@/lib/utils";

const button = cva("inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-[background-color,transform] active:scale-[0.98] disabled:opacity-50 disabled:active:scale-100 [&_svg]:size-[1.15em] [&_svg]:shrink-0 whitespace-nowrap", {
  variants: {
    variant: {
      primary: "bg-navy text-white hover:bg-navy-deep", tone: "bg-tone text-white hover:brightness-90", soft: "bg-tone-soft text-tone-ink hover:brightness-95",
      outline: "border border-line bg-white hover:bg-paper", ghost: "hover:bg-ink/5", danger: "bg-bad text-white hover:brightness-90", link: "text-turq underline underline-offset-4 decoration-1 hover:decoration-2 px-0! min-h-0!",
    },
    size: { md: "min-h-11 px-4 text-[0.95rem]", sm: "min-h-9 px-3 text-sm", lg: "min-h-13 px-6 text-lg", icon: "size-11" },
  },
  defaultVariants: { variant: "primary", size: "md" },
});
export type ButtonProps = React.ComponentProps<"button"> & VariantProps<typeof button> & { asChild?: boolean; busy?: boolean };
export function Button({ className, variant, size, asChild, busy, children, disabled, type, ...p }: ButtonProps) {
  if (asChild) return <Slot.Root className={cn(button({ variant, size }), className)} {...p}>{children}</Slot.Root>;
  return <button type={type ?? "button"} className={cn(button({ variant, size }), className)} disabled={disabled || busy} aria-busy={busy || undefined} {...p}>{busy ? <Loader2 className="animate-spin" aria-hidden /> : null}{children}</button>;
}

const field = "w-full rounded-lg border border-line bg-white px-3 text-ink placeholder:text-soft/70 focus-visible:border-turq disabled:bg-paper aria-invalid:border-bad";
export const Input = ({ className, ...p }: React.ComponentProps<"input">) => <input className={cn(field, "min-h-11", className)} {...p} />;
export const Textarea = ({ className, ...p }: React.ComponentProps<"textarea">) => <textarea className={cn(field, "min-h-24 py-2.5 leading-8", className)} {...p} />;
export const Select = ({ className, ...p }: React.ComponentProps<"select">) => <select className={cn(field, "min-h-11 pe-2", className)} {...p} />;

/** Label, control, hint and error tied together for screen readers. */
export function Field({ label, hint, error, children, className }: { label: string; hint?: React.ReactNode; error?: string; children: React.ReactElement<{ id?: string; "aria-invalid"?: boolean; "aria-describedby"?: string }>; className?: string }) {
  const auto = React.useId(), id = children.props.id ?? auto, note = `${id}-note`;
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={id} className="block text-sm font-semibold">{label}</label>
      {React.cloneElement(children, { id, "aria-invalid": !!error || undefined, "aria-describedby": error || hint ? note : undefined })}
      {error ? <p id={note} role="alert" className="text-sm text-bad">{error}</p> : hint ? <p id={note} className="text-sm leading-6 text-soft">{hint}</p> : null}
    </div>
  );
}
export const Card = ({ className, ...p }: React.ComponentProps<"section">) => <section className={cn("rounded-2xl border border-line bg-white p-4 sm:p-5", className)} {...p} />;
export function CardHead({ title, action, note }: { title: React.ReactNode; action?: React.ReactNode; note?: React.ReactNode }) {
  return <div className="mb-4 flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-lg">{title}</h2>{note ? <p className="text-sm text-soft">{note}</p> : null}</div>{action}</div>;
}
const badge = cva("inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[0.82rem] font-semibold leading-6 whitespace-nowrap", { variants: { tone: { neutral: "bg-ink/6 text-ink", tone: "bg-tone-soft text-tone-ink", good: "bg-good-soft text-good", warn: "bg-warn-soft text-warn", bad: "bg-bad-soft text-bad" } }, defaultVariants: { tone: "neutral" } });
export const Badge = ({ className, tone, ...p }: React.ComponentProps<"span"> & VariantProps<typeof badge>) => <span className={cn(badge({ tone }), className)} {...p} />;

export function Alert({ tone = "info", title, children, action, className }: { tone?: "info" | "warn" | "bad" | "good"; title?: string; children?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  const Icon = tone === "good" ? CheckCircle2 : tone === "info" ? Info : AlertTriangle;
  return (
    <div role={tone === "bad" ? "alert" : "status"} className={cn("flex items-start gap-3 rounded-xl p-3.5", { info: "bg-tone-soft text-tone-ink", warn: "bg-warn-soft text-warn", bad: "bg-bad-soft text-bad", good: "bg-good-soft text-good" }[tone], className)}>
      <Icon className="mt-1.5 size-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">{title ? <p className="font-bold">{title}</p> : null}{children ? <div className="text-[0.95rem]">{children}</div> : null}{action ? <div className="mt-2">{action}</div> : null}</div>
    </div>
  );
}
export function Empty({ title, children, action, icon }: { title: string; children?: React.ReactNode; action?: React.ReactNode; icon?: React.ReactNode }) {
  return <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">{icon ? <div className="text-soft [&_svg]:size-9">{icon}</div> : null}<p className="font-bold">{title}</p>{children ? <div className="max-w-md text-soft">{children}</div> : null}{action ? <div className="mt-2">{action}</div> : null}</div>;
}
export const Skeleton = ({ className }: { className?: string }) => <div aria-hidden className={cn("animate-pulse rounded-lg bg-ink/8", className)} />;
export function PageSkeleton() {
  return <div role="status" aria-label="در حال باز شدن" className="space-y-4"><Skeleton className="h-9 w-56" /><div className="grid gap-4 md:grid-cols-3"><Skeleton className="h-56" /><Skeleton className="h-56" /><Skeleton className="h-56" /></div><Skeleton className="h-40" /></div>;
}

export function Bar({ value, label, className }: { value: number; label: string; className?: string }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return <P.Root value={v} aria-label={label} getValueLabel={() => `${fa(v)} درصد`} className={cn("h-2 overflow-hidden rounded-full bg-ink/8", className)}><P.Indicator className="h-full rounded-full bg-tone" style={{ width: `${v}%` }} /></P.Root>;
}
export function Switch({ label, ...p }: { label: string } & React.ComponentProps<typeof S.Root>) {
  const id = React.useId();
  return (
    <div className="flex min-h-11 items-center gap-3">
      <S.Root id={id} className="relative h-7 w-12 shrink-0 rounded-full bg-ink/25 transition-colors data-[state=checked]:bg-turq disabled:opacity-50" {...p}><S.Thumb className="block size-5 translate-x-[-4px] rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[-24px]" /></S.Root>
      <label htmlFor={id} className="text-[0.95rem]">{label}</label>
    </div>
  );
}
export function Checkbox({ label, className, ...p }: { label: React.ReactNode } & React.ComponentProps<"input">) {
  return <label className={cn("flex min-h-9 items-start gap-2.5 text-[0.95rem]", className)}><input type="checkbox" className="mt-2 size-4.5 shrink-0 accent-turq" {...p} /><span>{label}</span></label>;
}

export const Tabs = T.Root;
export const TabPanel = ({ className, ...p }: React.ComponentProps<typeof T.Content>) => <T.Content className={cn("mt-5 focus-visible:outline-none", className)} {...p} />;
export function TabList({ items, label }: { items: { value: string; label: React.ReactNode }[]; label: string }) {
  return <T.List aria-label={label} className="flex gap-1 overflow-x-auto border-b border-line">{items.map((i) => <T.Trigger key={i.value} value={i.value} className="min-h-11 shrink-0 border-b-3 border-transparent px-3.5 font-semibold text-soft data-[state=active]:border-tone data-[state=active]:text-ink">{i.label}</T.Trigger>)}</T.List>;
}

export function Dialog({ open, onOpenChange, title, description, children, trigger, wide }: { open?: boolean; onOpenChange?: (o: boolean) => void; title: string; description?: React.ReactNode; children: React.ReactNode; trigger?: React.ReactNode; wide?: boolean }) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      {trigger ? <D.Trigger asChild>{trigger}</D.Trigger> : null}
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-navy-deep/45" />
        <D.Content {...(description ? {} : { "aria-describedby": undefined })} className={cn("fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:inset-auto sm:top-1/2 sm:left-1/2 sm:w-full sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl", wide ? "sm:max-w-3xl" : "sm:max-w-lg")}>
          <div className="mb-4 flex items-start justify-between gap-3"><D.Title className="text-xl">{title}</D.Title><D.Close asChild><Button variant="ghost" size="icon" className="-mt-1.5 -me-2" aria-label="بستن"><X /></Button></D.Close></div>
          {description ? <D.Description className="mb-4 text-soft">{description}</D.Description> : null}
          {children}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
/** Asks before a step that cannot be undone. */
export function Confirm({ trigger, title, children, action, onConfirm, danger = true }: { trigger: React.ReactNode; title: string; children: React.ReactNode; action: string; onConfirm: () => Promise<unknown>; danger?: boolean }) {
  const [open, setOpen] = React.useState(false), [busy, setBusy] = React.useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={title} trigger={trigger}>
      <div className="space-y-5"><div className="text-soft">{children}</div>
        <div className="flex gap-2"><Button variant={danger ? "danger" : "primary"} busy={busy} onClick={async () => { setBusy(true); try { await onConfirm(); setOpen(false); } finally { setBusy(false); } }}>{action}</Button><Button variant="outline" onClick={() => setOpen(false)}>انصراف</Button></div>
      </div>
    </Dialog>
  );
}
export function Tooltip({ text, children }: { text: string; children: React.ReactNode }) {
  return <Tip.Provider delayDuration={150}><Tip.Root><Tip.Trigger asChild>{children}</Tip.Trigger><Tip.Portal><Tip.Content sideOffset={6} className="z-50 max-w-64 rounded-lg bg-navy-deep px-3 py-1.5 text-sm text-white">{text}<Tip.Arrow className="fill-navy-deep" /></Tip.Content></Tip.Portal></Tip.Root></Tip.Provider>;
}
export const Table = ({ className, ...p }: React.ComponentProps<"table">) => <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0"><table className={cn("w-full min-w-[34rem] text-start text-[0.94rem] [&_td]:border-t [&_td]:border-line [&_td]:px-2.5 [&_td]:py-2.5 [&_th]:px-2.5 [&_th]:pb-2 [&_th]:text-start [&_th]:text-sm [&_th]:font-semibold [&_th]:text-soft", className)} {...p} /></div>;
export const Stat = ({ label, value, note }: { label: string; value: React.ReactNode; note?: React.ReactNode }) => <div><p className="text-sm text-soft">{label}</p><p className="text-2xl font-bold">{value}</p>{note ? <p className="text-sm text-soft">{note}</p> : null}</div>;
export function PageTitle({ title, note, action }: { title: string; note?: React.ReactNode; action?: React.ReactNode }) {
  return <header className="mb-5 flex flex-wrap items-end justify-between gap-3"><div className="min-w-0"><h1 className="text-2xl sm:text-[1.7rem]">{title}</h1>{note ? <p className="mt-1 max-w-2xl text-soft">{note}</p> : null}</div>{action}</header>;
}
