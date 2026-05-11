import { useState, useRef, useMemo, useEffect } from "react";
import {
  SCRIPTS,
  CATEGORIES,
  OS_OPTIONS,
  isOSSupported,
  type OS,
  type Category,
  type Script,
} from "./data/scripts";

// ─── Local UI types ───────────────────────────────────────────────────────────
interface ToastItem {
  id: number;
  message: string;
  type: "success" | "error" | "info";
}

// ─── Helper ───────────────────────────────────────────────────────────────────
// Browser OS detection. Prefers navigator.userAgentData (modern, structured)
// over navigator.userAgent (legacy and being deprecated). userAgentData is
// behind a feature flag in some browsers and undefined in Safari, so we
// gracefully fall back to UA string parsing.
function detectOS(): OS {
  // Modern API path
  type NavWithUaData = Navigator & {
    userAgentData?: { platform?: string };
  };
  const navUaData = (navigator as NavWithUaData).userAgentData;
  const platform = navUaData?.platform?.toLowerCase();
  if (platform) {
    if (platform.includes("win")) return "windows";
    if (platform.includes("mac")) return "mac";
    return "linux";
  }
  // Legacy fallback
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("win")) return "windows";
  if (ua.includes("mac")) return "mac";
  return "linux";
}

/**
 * In a downloaded .bat file, FOR loop variables must be doubled (`%%i`),
 * but in an interactive cmd.exe context (which is what `cmd.exe /c` is),
 * they stay single (`%i`). The data file uses `%i` because the CLI runs
 * commands via cmd.exe /c. When generating a .bat for download, we have
 * to translate single `%LETTER` (in FOR loop contexts) to `%%LETTER`.
 *
 * We detect FOR loops and convert their `%<letter>` parameter refs while
 * leaving environment variable refs (`%TEMP%`, `%USERPROFILE%`) alone.
 */
function escapeForBatch(cmd: string): string {
  if (!/\bFOR\b/i.test(cmd)) return cmd;
  return cmd.replace(/%([a-zA-Z])(?![a-zA-Z%])/g, "%%$1");
}

// OS-aware batch script generator. Windows uses :: comments + @echo off + CRLF;
// Unix uses # + LF + set -e. Only supported scripts for the chosen OS are
// included; admin-required scripts get a heads-up comment.
function generateScript(
  os: OS,
  selectedIds: Set<string>,
  scripts: Script[],
): string {
  const commands = Array.from(selectedIds)
    .map((id) => scripts.find((x) => x.id === id))
    .filter((s): s is Script => Boolean(s))
    .filter((s) => isOSSupported(s, os));

  if (os === "windows") {
    const needsAdmin = commands.some((s) => s.adminRequired);
    const lines: string[] = [
      "@echo off",
      ":: DevCache Cleaner — Batch Script",
      `:: Generated: ${new Date().toISOString()}`,
      ":: OS: Windows",
    ];
    if (needsAdmin) {
      lines.push(
        ":: ⚠ One or more commands require Administrator privileges.",
        ":: Run this .bat as administrator: right-click → Run as administrator.",
      );
    }
    lines.push("");
    commands.forEach((s) => {
      lines.push(`:: ${s.label}${s.adminRequired ? " (admin required)" : ""}`);
      lines.push(escapeForBatch(s.commands.windows));
      lines.push("");
    });
    return lines.join("\r\n");
  }

  const needsSudo = commands.some((s) => s.adminRequired);
  const lines: string[] = [
    "#!/usr/bin/env bash",
    "# DevCache Cleaner — Batch Script",
    `# Generated: ${new Date().toISOString()}`,
    `# OS: ${os}`,
  ];
  if (needsSudo) {
    lines.push(
      "# ⚠ One or more commands require sudo. Re-run this script with sudo.",
    );
  }
  lines.push("set -e", "");
  commands.forEach((s) => {
    lines.push(`# ${s.label}${s.adminRequired ? " (sudo required)" : ""}`);
    lines.push(s.commands[os]);
    lines.push("");
  });
  return lines.join("\n");
}

// ─── Sub-components ───────────────────────────────────────────────────────────
function Toast({
  toasts,
  remove,
}: {
  toasts: ToastItem[];
  remove: (id: number) => void;
}) {
  return (
    <div className="fixed bottom-6 right-6 z-50 flex flex-col gap-2 pointer-events-none">
      {toasts.map((t) => (
        <button
          key={t.id}
          onClick={() => remove(t.id)}
          aria-label={`${t.type}: ${t.message} (click to dismiss)`}
          className={`pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-xl shadow-2xl text-sm font-medium cursor-pointer transition-all duration-300 text-left
            ${t.type === "success" ? "bg-emerald-600 text-white" : ""}
            ${t.type === "error" ? "bg-red-600 text-white" : ""}
            ${t.type === "info" ? "bg-indigo-600 text-white" : ""}
          `}
        >
          <span aria-hidden="true">
            {t.type === "success" ? "✅" : t.type === "error" ? "❌" : "ℹ️"}
          </span>
          <span>{t.message}</span>
        </button>
      ))}
    </div>
  );
}

function ScriptCard({
  script,
  os,
  onCopy,
}: {
  script: Script;
  os: OS;
  onCopy: (text: string, label: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [dangerConfirmed, setDangerConfirmed] = useState(false);
  const cmd = script.commands[os];

  const handleDangerCopy = () => {
    if (!dangerConfirmed) {
      setDangerConfirmed(true);
      window.setTimeout(() => setDangerConfirmed(false), 3000);
      return;
    }
    onCopy(cmd, script.label);
    setDangerConfirmed(false);
  };

  return (
    <div
      className={`group relative rounded-2xl border bg-slate-900 transition-all duration-200 hover:shadow-lg hover:shadow-indigo-950/40 hover:-translate-y-0.5
        ${script.danger ? "border-red-800/50 hover:border-red-600/60" : "border-slate-700/60 hover:border-indigo-500/50"}
      `}
    >
      <div className="absolute top-3 right-3 flex gap-1">
        {script.adminRequired && (
          <div className="flex items-center gap-1 bg-fuchsia-900/60 border border-fuchsia-700/50 text-fuchsia-200 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full">
            🔒 Admin
          </div>
        )}
        {script.danger && (
          <div className="flex items-center gap-1 bg-red-900/60 border border-red-700/50 text-red-300 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full">
            ⚠ Danger
          </div>
        )}
      </div>

      <div className="p-5">
        <div className="flex items-start gap-3 pr-24">
          <div
            className={`mt-0.5 flex-shrink-0 w-9 h-9 rounded-lg flex items-center justify-center text-lg
              ${script.danger ? "bg-red-900/40" : "bg-indigo-900/40"}`}
          >
            {CATEGORIES.find((c) => c.id === script.category)?.icon ?? "⚡"}
          </div>
          <div>
            <h3 className="font-semibold text-slate-100 text-sm leading-snug">
              {script.label}
            </h3>
            <p className="text-slate-400 text-xs mt-0.5 leading-relaxed">
              {script.description}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 mt-3">
          {script.tags.map((tag) => (
            <span
              key={tag}
              className="text-[10px] font-mono bg-slate-800 text-slate-400 border border-slate-700/50 px-2 py-0.5 rounded-md"
            >
              {tag}
            </span>
          ))}
        </div>

        <div
          className={`mt-4 rounded-xl overflow-hidden border transition-all
            ${script.danger ? "border-red-900/40" : "border-slate-700/40"}`}
        >
          <div className="flex items-center justify-between bg-slate-950/80 px-3 py-1.5">
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-red-500/70" aria-hidden="true" />
              <span className="w-2.5 h-2.5 rounded-full bg-yellow-500/70" aria-hidden="true" />
              <span className="w-2.5 h-2.5 rounded-full bg-green-500/70" aria-hidden="true" />
              <span className="ml-2 text-slate-500 text-[10px] font-mono">
                {os === "windows" ? "cmd / powershell" : os === "mac" ? "terminal" : "bash"}
              </span>
            </div>

            {script.danger ? (
              <button
                onClick={handleDangerCopy}
                aria-label={
                  dangerConfirmed
                    ? `Confirm copy of dangerous command: ${script.label}`
                    : `Copy dangerous command: ${script.label}`
                }
                className={`flex items-center gap-1.5 text-[11px] font-medium transition-colors px-2 py-1 rounded-md ${
                  dangerConfirmed
                    ? "text-red-400 hover:text-red-300 bg-red-900/30 hover:bg-red-900/50 ring-1 ring-red-700/40"
                    : "text-yellow-500 hover:text-yellow-400 hover:bg-yellow-900/20"
                }`}
              >
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                </svg>
                {dangerConfirmed ? "⚠ Confirm Copy" : "Copy"}
              </button>
            ) : (
              <button
                onClick={() => onCopy(cmd, script.label)}
                aria-label={`Copy command: ${script.label}`}
                className="flex items-center gap-1.5 text-[11px] font-medium text-indigo-400 hover:text-indigo-300 transition-colors px-2 py-1 rounded-md hover:bg-indigo-900/30"
              >
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                </svg>
                Copy
              </button>
            )}
          </div>
          <div
            className={`bg-slate-950 px-4 py-3 font-mono text-xs leading-relaxed text-emerald-400 overflow-x-auto whitespace-pre-wrap transition-all ${
              !expanded && cmd.length > 80 ? "max-h-16 overflow-hidden" : "max-h-none"
            }`}
          >
            {cmd}
          </div>
          {cmd.length > 80 && (
            <button
              onClick={() => setExpanded((e) => !e)}
              className="w-full text-center text-[10px] text-slate-500 hover:text-slate-300 bg-slate-950 border-t border-slate-800/50 py-1.5 transition-colors"
            >
              {expanded ? "▲ Collapse" : "▼ Show full command"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Main App ─────────────────────────────────────────────────────────────────
export default function App() {
  const [os, setOs] = useState<OS>(detectOS);
  const [activeCategory, setActiveCategory] = useState<Category | "all">("all");
  const [search, setSearch] = useState("");
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const toastCounter = useRef(0);

  // Pre-filter to scripts that support the current OS.
  const osSupportedScripts = useMemo(
    () => SCRIPTS.filter((s) => isOSSupported(s, os)),
    [os],
  );

  const addToast = (message: string, type: ToastItem["type"] = "success") => {
    const id = ++toastCounter.current;
    setToasts((prev) => [...prev, { id, message, type }]);
    window.setTimeout(
      () => setToasts((prev) => prev.filter((t) => t.id !== id)),
      3500,
    );
  };
  const removeToast = (id: number) =>
    setToasts((prev) => prev.filter((t) => t.id !== id));

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      addToast(`Copied: ${label}`, "success");
    } catch {
      addToast("Failed to copy — check clipboard permissions.", "error");
    }
  };

  const filteredScripts = osSupportedScripts.filter((s) => {
    const matchCat = activeCategory === "all" || s.category === activeCategory;
    const q = search.toLowerCase();
    const matchSearch =
      !q ||
      s.label.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q) ||
      s.tags.some((t) => t.includes(q)) ||
      s.category.includes(q);
    return matchCat && matchSearch;
  });

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // When the OS switches, prune selected IDs that aren't supported on the new
  // OS so the batch export stays consistent.
  const cleanSelected = useMemo(() => {
    const next = new Set<string>();
    for (const id of selectedIds) {
      const s = SCRIPTS.find((x) => x.id === id);
      if (s && isOSSupported(s, os)) next.add(id);
    }
    return next;
  }, [selectedIds, os]);

  const batchScript = useMemo(
    () => generateScript(os, cleanSelected, SCRIPTS),
    [os, cleanSelected],
  );

  const stats = {
    total: osSupportedScripts.length,
    shown: filteredScripts.length,
    danger: osSupportedScripts.filter((s) => s.danger).length,
  };

  // ── Modal effects: Escape to close + body scroll lock ───────────────────
  useEffect(() => {
    if (!showBatchModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowBatchModal(false);
    };
    window.addEventListener("keydown", onKey);
    // Lock background scroll while modal is open.
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [showBatchModal]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans">
      <Toast toasts={toasts} remove={removeToast} />

      {/* ── Navbar ── */}
      <header className="sticky top-0 z-40 bg-slate-950/80 backdrop-blur-xl border-b border-slate-800/60">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-shrink-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-900/50">
              <svg className="w-5 h-5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden="true">
                <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
              </svg>
            </div>
            <div className="hidden sm:block">
              <span className="text-sm font-bold text-slate-100 tracking-tight">DevCache Cleaner</span>
              <span className="hidden md:inline text-xs text-slate-500 ml-2">— Script Hub</span>
            </div>
          </div>

          <div className="flex items-center bg-slate-900 border border-slate-700/50 rounded-xl p-1 gap-0.5" role="group" aria-label="Operating system">
            {OS_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                onClick={() => setOs(opt.id)}
                aria-pressed={os === opt.id}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-200
                  ${os === opt.id
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-800"
                  }`}
              >
                <span aria-hidden="true">{opt.icon}</span>
                <span className="hidden sm:inline">{opt.label}</span>
              </button>
            ))}
          </div>

          <button
            onClick={() => setShowBatchModal(true)}
            aria-label={`Open batch export (${cleanSelected.size} selected)`}
            className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium border transition-all duration-200
              ${cleanSelected.size > 0
                ? "bg-indigo-600 border-indigo-500 text-white hover:bg-indigo-500"
                : "bg-slate-900 border-slate-700/50 text-slate-400 hover:text-slate-200 hover:border-slate-600"
              }`}
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
              <polyline points="16 6 12 2 8 6" />
              <line x1="12" y1="2" x2="12" y2="15" />
            </svg>
            <span className="hidden sm:inline">Batch Export</span>
            {cleanSelected.size > 0 && (
              <span className="bg-white/20 text-white rounded-full px-1.5 py-0.5 text-[10px] font-bold">
                {cleanSelected.size}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* ── Hero ── */}
      <section className="relative overflow-hidden border-b border-slate-800/50">
        <div className="absolute inset-0 bg-gradient-to-br from-indigo-950/40 via-slate-950 to-violet-950/30 pointer-events-none" />
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[600px] h-[200px] bg-indigo-600/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20 text-center">
          <div className="inline-flex items-center gap-2 bg-indigo-900/40 border border-indigo-700/40 text-indigo-300 text-xs font-medium px-3 py-1.5 rounded-full mb-6">
            <span className="w-1.5 h-1.5 bg-indigo-400 rounded-full animate-pulse" aria-hidden="true" />
            {stats.total} scripts available for {OS_OPTIONS.find((o) => o.id === os)?.label}
          </div>
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight text-white mb-4 leading-tight">
            Clean Your Dev Environment
            <br />
            <span className="bg-gradient-to-r from-indigo-400 to-violet-400 bg-clip-text text-transparent">
              In One Command
            </span>
          </h1>
          <p className="text-slate-400 text-base sm:text-lg max-w-2xl mx-auto mb-8 leading-relaxed">
            Production-ready cache clearing scripts for every tool in your stack — plus
            Windows system repair (SFC, DISM, chkdsk). Auto-detected for your OS.
          </p>

          <div className="flex items-center justify-center gap-6 sm:gap-10 text-center">
            {[
              { value: stats.total, label: "Available Scripts" },
              { value: CATEGORIES.length - 1, label: "Categories" },
              { value: "3", label: "OS Supported" },
            ].map((s) => (
              <div key={s.label}>
                <div className="text-2xl font-black text-indigo-400">{s.value}</div>
                <div className="text-xs text-slate-500 mt-0.5">{s.label}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Controls ── */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <div className="relative mb-5">
          <svg
            className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.35-4.35" />
          </svg>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search scripts by name, category, or tag…"
            aria-label="Search scripts"
            className="w-full bg-slate-900 border border-slate-700/60 rounded-xl pl-11 pr-10 py-3 text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/50 transition-all"
          />
          {search && (
            <button
              onClick={() => setSearch("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
              aria-label="Clear search"
            >
              ✕
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-2 mb-6">
          {CATEGORIES.filter((cat) => {
            if (cat.id === "all") return true;
            return osSupportedScripts.some((s) => s.category === cat.id);
          }).map((cat) => {
            const count =
              cat.id === "all"
                ? osSupportedScripts.length
                : osSupportedScripts.filter((s) => s.category === cat.id).length;
            return (
              <button
                key={cat.id}
                onClick={() => setActiveCategory(cat.id)}
                aria-pressed={activeCategory === cat.id}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-all duration-200
                  ${activeCategory === cat.id
                    ? "bg-indigo-600 border-indigo-500 text-white shadow-sm shadow-indigo-900/40"
                    : "bg-slate-900 border-slate-700/50 text-slate-400 hover:text-slate-200 hover:border-slate-600"
                  }`}
              >
                <span aria-hidden="true">{cat.icon}</span>
                <span>{cat.label}</span>
                <span
                  className={`text-[10px] rounded-full px-1.5 py-0.5 font-bold
                    ${activeCategory === cat.id ? "bg-white/20 text-white" : "bg-slate-800 text-slate-500"}`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between mb-4">
          <p className="text-xs text-slate-500">
            Showing{" "}
            <span className="text-slate-300 font-semibold">{filteredScripts.length}</span> of{" "}
            <span className="text-slate-300 font-semibold">{osSupportedScripts.length}</span> scripts
            {search && (
              <span>
                {" "}
                for "<span className="text-indigo-400">{search}</span>"
              </span>
            )}
          </p>
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                const allSelected =
                  filteredScripts.length > 0 &&
                  filteredScripts.every((s) => selectedIds.has(s.id));
                if (allSelected) {
                  setSelectedIds((prev) => {
                    const next = new Set(prev);
                    filteredScripts.forEach((s) => next.delete(s.id));
                    return next;
                  });
                } else {
                  const allIds = new Set(filteredScripts.map((s) => s.id));
                  setSelectedIds((prev) => new Set([...prev, ...allIds]));
                }
              }}
              className="text-xs text-indigo-400 hover:text-indigo-300 transition-colors"
            >
              {filteredScripts.length > 0 &&
              filteredScripts.every((s) => selectedIds.has(s.id))
                ? "Deselect Visible"
                : "Select Visible"}
            </button>
            {cleanSelected.size > 0 && (
              <button
                onClick={() => setSelectedIds(new Set())}
                className="text-xs text-slate-500 hover:text-slate-300 transition-colors"
              >
                Clear ({cleanSelected.size})
              </button>
            )}
          </div>
        </div>

        {filteredScripts.length === 0 ? (
          <div className="text-center py-24 text-slate-500">
            <div className="text-4xl mb-4" aria-hidden="true">🔍</div>
            <p className="text-lg font-medium text-slate-400">No scripts found</p>
            <p className="text-sm mt-1">Try a different search, category, or OS</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredScripts.map((script) => (
              <div key={script.id} className="relative group">
                <button
                  onClick={() => toggleSelect(script.id)}
                  className={`absolute top-3 left-3 z-10 w-5 h-5 rounded-md border-2 flex items-center justify-center transition-all
                    ${selectedIds.has(script.id)
                      ? "bg-indigo-600 border-indigo-500"
                      : "bg-transparent border-slate-600 hover:border-indigo-500 opacity-0 group-hover:opacity-100"
                    }`}
                  style={{ opacity: selectedIds.has(script.id) ? 1 : undefined }}
                  aria-label={`${selectedIds.has(script.id) ? "Deselect" : "Select"} ${script.label}`}
                  aria-pressed={selectedIds.has(script.id)}
                >
                  {selectedIds.has(script.id) && (
                    <svg className="w-3 h-3 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} aria-hidden="true">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  )}
                </button>
                <ScriptCard script={script} os={os} onCopy={handleCopy} />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Footer ── */}
      <footer className="mt-16 border-t border-slate-800/60 bg-slate-950/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <div className="w-5 h-5 rounded-md bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center">
              <svg className="w-3 h-3 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
                <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
              </svg>
            </div>
            <span>DevCache Cleaner — Script Hub</span>
          </div>
          <div className="flex items-center gap-4">
            <span>Built with React + Tailwind CSS</span>
            <span className="text-slate-700" aria-hidden="true">|</span>
            <a
              href="https://github.com/DEVTHAKUR-90/devcache-cleaner"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-indigo-400 transition-colors flex items-center gap-1"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z" />
              </svg>
              GitHub
            </a>
          </div>
        </div>
      </footer>

      {/* ── Batch Export Modal ── */}
      {showBatchModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          onClick={(e) => e.target === e.currentTarget && setShowBatchModal(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="batch-modal-title"
        >
          <div className="bg-slate-900 border border-slate-700/60 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between p-5 border-b border-slate-800">
              <div>
                <h2 id="batch-modal-title" className="font-bold text-slate-100">Batch Script Export</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {cleanSelected.size === 0
                    ? "No scripts selected — select cards to build your batch script"
                    : `${cleanSelected.size} script${cleanSelected.size > 1 ? "s" : ""} selected for ${
                        OS_OPTIONS.find((o) => o.id === os)?.label
                      }`}
                </p>
              </div>
              <button
                onClick={() => setShowBatchModal(false)}
                className="text-slate-500 hover:text-slate-300 transition-colors text-xl leading-none"
                aria-label="Close batch export"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {cleanSelected.size === 0 ? (
                <div className="text-center py-12 text-slate-500">
                  <div className="text-3xl mb-3" aria-hidden="true">📋</div>
                  <p>Close this modal and check the boxes on the script cards you want to batch.</p>
                </div>
              ) : (
                <pre className="bg-slate-950 rounded-xl p-4 text-xs text-emerald-400 font-mono whitespace-pre-wrap overflow-x-auto border border-slate-800">
                  {batchScript}
                </pre>
              )}
            </div>

            {cleanSelected.size > 0 && (
              <div className="p-5 border-t border-slate-800 flex gap-3">
                <button
                  onClick={() => handleCopy(batchScript, "Batch Script")}
                  className="flex-1 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2.5 rounded-xl text-sm transition-colors flex items-center justify-center gap-2"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                  </svg>
                  Copy All Commands
                </button>
                <button
                  onClick={() => {
                    const blob = new Blob([batchScript], {
                      type:
                        os === "windows" ? "application/bat" : "application/x-sh",
                    });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `devcache-cleaner-${os}.${os === "windows" ? "bat" : "sh"}`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                    addToast("Script file downloaded!", "success");
                  }}
                  className="flex-1 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold py-2.5 rounded-xl text-sm transition-colors flex items-center justify-center gap-2"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </svg>
                  Download as File
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
