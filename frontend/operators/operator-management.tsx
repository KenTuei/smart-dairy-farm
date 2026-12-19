"use client";

import { useActionState } from "react";
import { createOperator, resetOperatorPassword, setOperatorActiveState } from "@/backend/operators/actions";
import type { OperatorAccount, OperatorActionState } from "@/backend/operators/operator-types";

const initialState: OperatorActionState = { success: false, message: "" };
const inputClass = "mt-1.5 min-h-11 w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-sm text-foreground shadow-sm outline-none transition focus:border-forest focus:ring-2 focus:ring-sage-light";

function ActionMessage({ state }: { state: OperatorActionState }) {
  if (!state.message) return null;
  return <p role={state.success ? "status" : "alert"} className={`mt-3 rounded-lg px-3 py-2 text-sm ${state.success ? "bg-sage-light text-forest-dark" : "bg-red-50 text-red-800"}`}>{state.message}</p>;
}

export function CreateOperatorForm() {
  const [state, action, pending] = useActionState(createOperator, initialState);
  return (
    <form action={action} className="rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6">
      <div className="mb-5"><p className="text-xs font-semibold uppercase tracking-[0.14em] text-sage">New account</p><h2 className="mt-1 text-xl font-semibold text-forest-dark">Create an operator</h2><p className="mt-1 text-sm leading-6 text-muted">The account is created with the OPERATOR role. Share the initial password securely.</p></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium">Full name<input className={inputClass} name="fullName" autoComplete="name" maxLength={160} required /></label>
        <label className="text-sm font-medium">Email address<input className={inputClass} name="email" type="email" autoComplete="email" maxLength={254} required /></label>
        <label className="text-sm font-medium sm:col-span-2">Temporary password<input className={inputClass} name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /><span className="mt-1 block text-xs font-normal text-muted">Use 12–128 characters. The password is never displayed after submission.</span></label>
      </div>
      {state.fieldErrors && Object.entries(state.fieldErrors).map(([field, messages]) => <p key={field} className="mt-2 text-sm text-red-700">{field}: {messages[0]}</p>)}
      <ActionMessage state={state} />
      <button disabled={pending} className="mt-5 min-h-11 rounded-xl bg-forest px-5 text-sm font-semibold text-white hover:bg-forest-dark disabled:cursor-wait disabled:opacity-60">{pending ? "Creating…" : "Create operator account"}</button>
    </form>
  );
}

function OperatorStatusForm({ operator }: { operator: OperatorAccount }) {
  const [state, action, pending] = useActionState(setOperatorActiveState, initialState);
  return (
    <form action={action} className="min-w-0">
      <input type="hidden" name="userId" value={operator.id} />
      <input type="hidden" name="active" value={operator.membershipIsActive ? "false" : "true"} />
      <button disabled={pending} className={`min-h-10 rounded-lg border px-3 text-xs font-semibold disabled:opacity-60 ${operator.membershipIsActive ? "border-amber-200 text-amber-900 hover:bg-amber-50" : "border-sage bg-sage-light text-forest-dark hover:bg-[#dce8d9]"}`}>
        {pending ? "Saving…" : operator.membershipIsActive ? "Deactivate membership" : "Activate membership"}
      </button>
      <ActionMessage state={state} />
    </form>
  );
}

function OperatorPasswordForm({ operator }: { operator: OperatorAccount }) {
  const [state, action, pending] = useActionState(resetOperatorPassword, initialState);
  return (
    <form action={action} className="mt-4 border-t border-border pt-4">
      <input type="hidden" name="userId" value={operator.id} />
      <label className="block text-xs font-semibold text-muted">Set a new password<input className={inputClass} name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>
      {state.fieldErrors?.password && <p className="mt-1 text-sm text-red-700">{state.fieldErrors.password[0]}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-3"><button disabled={pending} className="min-h-10 rounded-lg border border-border px-3.5 text-xs font-semibold text-forest-dark hover:bg-surface-muted disabled:opacity-60">{pending ? "Saving…" : "Reset password"}</button><ActionMessage state={state} /></div>
    </form>
  );
}

export function OperatorList({ operators }: { operators: OperatorAccount[] }) {
  if (!operators.length) return <section className="rounded-2xl border border-dashed border-border bg-surface p-7 text-center"><h2 className="font-semibold text-forest-dark">No operators yet</h2><p className="mt-1 text-sm text-muted">Create an operator account above to give a team member farm access.</p></section>;

  return (
    <section className="space-y-3" aria-label="Operator accounts">
      {operators.map((operator) => (
        <article key={operator.id} className="rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0"><h2 className="truncate text-base font-semibold text-forest-dark">{operator.fullName}</h2><p className="mt-1 break-all text-sm text-muted">{operator.email}</p><p className="mt-2 text-xs text-muted">Added {operator.createdAt.toLocaleDateString("en-KE", { dateStyle: "medium", timeZone: "Africa/Nairobi" })}</p></div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex flex-wrap gap-2">
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${operator.membershipIsActive ? "bg-sage-light text-forest-dark" : "bg-surface-muted text-muted"}`}>{operator.membershipIsActive ? "Active in this farm" : "Inactive in this farm"}</span>
                {!operator.userIsActive && <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">Globally disabled</span>}
              </div>
              {!operator.userIsActive && <p className="max-w-sm text-xs leading-5 text-amber-900">This global account is disabled. It must be re-enabled separately before login is possible.</p>}
              {(operator.userIsActive || operator.membershipIsActive) && <OperatorStatusForm operator={operator} />}
            </div>
          </div>
          <OperatorPasswordForm operator={operator} />
        </article>
      ))}
    </section>
  );
}
