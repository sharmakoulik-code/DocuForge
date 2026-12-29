import * as Progress from "@radix-ui/react-progress";
import { AlertTriangle, RotateCw } from "lucide-react";
import type { ReactNode } from "react";
import { ApiError } from "../api";

export function Panel({
  children,
  className = "",
  title,
  eyebrow,
  action,
}: {
  children: ReactNode;
  className?: string;
  title?: string;
  eyebrow?: string;
  action?: ReactNode;
}) {
  return (
    <section className={`panel ${className}`}>
      {(title || eyebrow || action) && (
        <header className="panel-header">
          <div>
            {eyebrow && <span className="eyebrow">{eyebrow}</span>}
            {title && <h2>{title}</h2>}
          </div>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function Meter({ value, label }: { value: number; label: string }) {
  const safe = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  return (
    <div className="meter-wrap">
      <div className="meter-label">
        <span>{label}</span>
        <strong>{Math.round(safe)}%</strong>
      </div>
      <Progress.Root className="meter" value={safe} max={100} aria-label={label}>
        <Progress.Indicator className="meter-fill" style={{ transform: `translateX(-${100 - safe}%)` }} />
      </Progress.Root>
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const tone = ["running", "healthy", "online", "completed", "draft"].includes(status)
    ? "success"
    : ["failed", "offline", "stopped", "stale"].includes(status)
      ? "danger"
      : ["queued", "running", "handling", "waiting_for_storage"].includes(status)
        ? "active"
        : "neutral";
  return <span className={`status-badge ${tone}`}>{status.replaceAll("_", " ")}</span>;
}

export function ErrorNotice({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null;
  const code = error instanceof ApiError ? error.code : null;
  const title =
    code === "REVISION_CONFLICT"
      ? "This changed in another tab"
      : code === "STORAGE_NOT_CONFIGURED"
        ? "Project storage is required"
        : code === "SUPERVISOR_NOT_RUNNING"
          ? "The local supervisor is not running"
          : code === "PROJECTS_BUSY" || code === "SETTINGS_BUSY"
            ? "The local files are busy"
            : "Something needs attention";
  const message = error instanceof Error ? error.message : String(error);
  const guidance =
    code === "REVISION_CONFLICT"
      ? "Close this editor and reopen the project to load the newest revision before editing again."
      : code === "STORAGE_NOT_CONFIGURED"
        ? "Open Storage Manager and choose a writable project volume."
        : code === "SUPERVISOR_NOT_RUNNING"
          ? "Start DocuForge with START-DOCUFORGE.cmd, then retry."
          : code === "PROJECTS_BUSY" || code === "SETTINGS_BUSY"
            ? "Wait a moment for the other local write to finish, then try again."
            : null;
  return (
    <div className="notice danger error-notice" role="alert">
      <AlertTriangle aria-hidden="true" />
      <div>
        <strong>{title}</strong>
        <span>{message}</span>
        {guidance && <span>{guidance}</span>}
        {code && <small>{code}</small>}
      </div>
      {onRetry && !(code === "REVISION_CONFLICT" || code === "STORAGE_NOT_CONFIGURED") && <button type="button" className="button ghost compact" onClick={onRetry}><RotateCw size={14} /> Retry</button>}
    </div>
  );
}

export function LoadingBlock({ label = "Loading local data…" }: { label?: string }) {
  return (
    <div className="loading-block" aria-live="polite">
      <span className="spinner" /> {label}
    </div>
  );
}

export function EmptyState({
  title,
  text,
  action,
}: {
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-mark">DF</div>
      <h3>{title}</h3>
      <p>{text}</p>
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}
