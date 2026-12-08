"use client";

import { useState } from "react";
import { X, Zap, AlertTriangle, UserMinus, Check, Loader2 } from "lucide-react";
import clsx from "clsx";
import { supabase } from "@/lib/supabaseClient";

type Workflow = {
  id: string;
  name: string;
  description: string;
  icon: "at-risk" | "churned";
};

const WORKFLOWS: Workflow[] = [
  {
    id: "at-risk",
    name: "At Risk — Win Back",
    description:
      "10% off reorder + freight cap. 2-email sequence over 3 weeks. CC sales rep.",
    icon: "at-risk",
  },
  {
    id: "churned",
    name: "Churned — Re-Engagement",
    description:
      "20% off reorder + freight cap. 2-email sequence over 3 weeks. CC Maria.",
    icon: "churned",
  },
];

type Props = {
  open: boolean;
  onClose: () => void;
  selectedIds: Set<string>;
  customerType: "wholesale" | "d2c";
  /** Map of id → display name for selected customers */
  customerNames: Record<string, string>;
  onComplete: () => void;
};

export default function AssignWorkflowModal({
  open,
  onClose,
  selectedIds,
  customerType,
  customerNames,
  onComplete,
}: Props) {
  const [selectedWorkflow, setSelectedWorkflow] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{
    success: number;
    skipped: number;
  } | null>(null);

  if (!open) return null;

  async function handleAssign() {
    if (!selectedWorkflow) return;
    setSaving(true);
    setResult(null);

    const ids = Array.from(selectedIds);
    const rows = ids.map((id) => ({
      workflow_id: selectedWorkflow,
      customer_type: customerType,
      customer_id: id,
      customer_name: customerNames[id] || id,
      status: "enrolled",
      current_step: "trigger",
    }));

    // Upsert — skip duplicates
    const { data, error } = await supabase
      .from("workflow_enrollments")
      .upsert(rows, { onConflict: "workflow_id,customer_id", ignoreDuplicates: true })
      .select();

    const inserted = data?.length ?? 0;
    const skipped = ids.length - inserted;

    setSaving(false);
    setResult({ success: inserted, skipped });
  }

  function handleDone() {
    setResult(null);
    setSelectedWorkflow(null);
    onComplete();
    onClose();
  }

  const count = selectedIds.size;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div
        className="sales-fade absolute inset-0 bg-brand-900/30 backdrop-blur-[3px]"
        onClick={onClose}
      />

      {/* Modal */}
      <div className="sales-settle relative bg-white rounded-[1.375rem] shadow-[0_40px_90px_-30px_rgb(16_41_58/0.55)] ring-1 ring-brand-900/5 w-full max-w-lg mx-4 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-brand-900/8 bg-gradient-to-b from-brand-50/80 to-white">
          <div>
            <h2 className="text-lg font-semibold text-ink">
              Assign to a workflow
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              {count} {customerType} customer{count !== 1 ? "s" : ""} selected
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="p-2 rounded-xl hover:bg-brand-50 transition"
          >
            <X size={18} className="text-ink-subtle" />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-4">
          {!result ? (
            <>
              {/* Workflow options */}
              <div className="space-y-2.5">
                <div className="text-xs font-medium uppercase tracking-wider text-ink-muted">
                  Select a workflow
                </div>
                {WORKFLOWS.map((wf) => {
                  const isSelected = selectedWorkflow === wf.id;
                  return (
                    <button
                      key={wf.id}
                      onClick={() => setSelectedWorkflow(wf.id)}
                      className={clsx(
                        "w-full flex items-center gap-4 px-4 py-3.5 rounded-xl border-2 text-left transition-all",
                        isSelected
                          ? "border-brand-600 bg-brand-50 shadow-sm"
                          : "border-brand-900/10 hover:border-brand-500/50 hover:bg-brand-50/50"
                      )}
                    >
                      <div
                        className={clsx(
                          "w-10 h-10 rounded-xl flex items-center justify-center shrink-0",
                          wf.icon === "at-risk"
                            ? "bg-amber-100"
                            : "bg-rose-100"
                        )}
                      >
                        {wf.icon === "at-risk" ? (
                          <AlertTriangle
                            size={20}
                            className="text-amber-600"
                          />
                        ) : (
                          <UserMinus size={20} className="text-rose-600" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-ink">
                          {wf.name}
                        </div>
                        <div className="text-xs text-ink-muted mt-0.5">
                          {wf.description}
                        </div>
                      </div>
                      {isSelected && (
                        <div className="w-6 h-6 rounded-full bg-gradient-to-b from-brand-500 to-brand-600 flex items-center justify-center shrink-0">
                          <Check size={14} className="text-white" />
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Customer preview */}
              <div className="rounded-xl border border-brand-900/10 bg-brand-50/50 px-4 py-3">
                <div className="text-[11px] font-medium uppercase tracking-wider text-ink-muted mb-2">
                  Enrolling {count} customer{count !== 1 ? "s" : ""}
                </div>
                <div className="max-h-32 overflow-y-auto space-y-1">
                  {Array.from(selectedIds)
                    .slice(0, 10)
                    .map((id) => (
                      <div
                        key={id}
                        className="text-xs text-ink-muted flex items-center gap-2"
                      >
                        <div className="w-1.5 h-1.5 rounded-full bg-brand-500/50" />
                        <span className="truncate">
                          {customerNames[id] || id}
                        </span>
                      </div>
                    ))}
                  {count > 10 && (
                    <div className="text-xs text-ink-subtle pl-3.5">
                      + {count - 10} more…
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            /* Result */
            <div className="text-center py-4">
              <div className="w-14 h-14 rounded-2xl bg-emerald-100 flex items-center justify-center mx-auto mb-3">
                <Check size={28} className="text-emerald-600" />
              </div>
              <div className="text-lg font-semibold text-ink">
                {result.success} customer{result.success !== 1 ? "s" : ""}{" "}
                enrolled
              </div>
              {result.skipped > 0 && (
                <div className="text-sm text-ink-muted mt-1">
                  {result.skipped} already enrolled (skipped)
                </div>
              )}
              <div className="text-xs text-ink-subtle mt-2">
                Assigned to{" "}
                <span className="font-medium text-ink-muted">
                  {WORKFLOWS.find((w) => w.id === selectedWorkflow)?.name}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-6 py-3.5 border-t border-brand-900/8 bg-white">
          {!result ? (
            <>
              <button
                onClick={onClose}
                className="glass-btn"
              >
                Cancel
              </button>
              <button
                onClick={handleAssign}
                disabled={!selectedWorkflow || saving}
                className="glass-btn glass-btn-primary disabled:opacity-40"
              >
                {saving ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    Enrolling…
                  </>
                ) : (
                  <>
                    <Zap size={14} />
                    Enroll {count.toLocaleString()} customer{count !== 1 ? "s" : ""}
                  </>
                )}
              </button>
            </>
          ) : (
            <button
              onClick={handleDone}
              className="glass-btn glass-btn-primary"
            >
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
