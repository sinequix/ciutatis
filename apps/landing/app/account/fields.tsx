import { AlertCircle, CheckCircle2 } from "lucide-react";

export function Field({
  label,
  value,
  onChange,
  type = "text",
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "email" | "password";
  autoComplete: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">{label}</span>
      <input
        className="w-full rounded-lg border border-[var(--border-strong)] bg-white/60 px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete={autoComplete}
      />
    </label>
  );
}

export function Message({ tone, children }: { tone: "error" | "done"; children: React.ReactNode }) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className="flex items-start gap-2 rounded-lg border border-[var(--border-strong)] bg-white/60 px-3 py-2 text-sm text-[var(--ink)]"
    >
      {tone === "error" ? (
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
      ) : (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]" />
      )}
      <span>{children}</span>
    </div>
  );
}

export function SubmitButton({ busy, working, children }: { busy: boolean; working: string; children: React.ReactNode }) {
  return (
    <button type="submit" disabled={busy} className="hero-button-solid w-full justify-center disabled:opacity-60">
      {busy ? working : children}
    </button>
  );
}

export function TextButton({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="text-sm font-medium text-[var(--ink)] underline hover:text-[var(--accent)] disabled:opacity-60"
    >
      {children}
    </button>
  );
}
