"use client";

import { useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { cancelRemindersFor } from "@/lib/orderActions";
import type { StorefrontOrder } from "@/lib/storefrontOrder";

/**
 * Confirm cancelling one order or several. Cancelling stops FMG doing anything
 * more with them (no Fishbowl entry, shipping emails or card charge); the list
 * says what still has to be done elsewhere.
 */
export default function CancelOrdersDialog({
  orders,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  orders: StorefrontOrder[];
  busy: boolean;
  error: string | null;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const todo = cancelRemindersFor(orders);
  const one = orders.length === 1;

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/40 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}
      onKeyDown={(e) => e.key === "Escape" && !busy && onClose()}
    >
      <div role="dialog" aria-modal="true" aria-label="Cancel orders" className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
        <h2 className="text-base font-semibold text-gray-900">{one ? "Cancel this order?" : `Cancel ${orders.length} orders?`}</h2>
        <p className="mt-1.5 text-sm text-gray-500">
          FMG stops working on {one ? "it" : "them"}: no Fishbowl entry, no shipping emails, no card charge. You can undo
          this.
        </p>

        {todo.length ? (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3.5">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-800">
              <AlertTriangle size={13} /> Still to do yourself
            </p>
            <ul className="mt-2 space-y-1.5 text-sm text-amber-900">
              {todo.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <label className="mt-4 block text-xs font-medium text-gray-500" htmlFor="cancel-reason">
          Why (optional, kept with the order)
        </label>
        <textarea
          id="cancel-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          maxLength={500}
          placeholder="Customer asked to cancel"
          className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-900 focus:border-gray-400 focus:outline-none"
        />

        {error ? <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}

        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="rounded-lg px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50">
            Keep {one ? "it" : "them"}
          </button>
          <button
            type="button"
            onClick={() => onConfirm(reason)}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : null}
            {one ? "Cancel order" : `Cancel ${orders.length} orders`}
          </button>
        </div>
      </div>
    </div>
  );
}
