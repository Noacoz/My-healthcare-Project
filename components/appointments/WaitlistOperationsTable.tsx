type WaitlistEntry = {
  $id: string;
  userId: string;
  doctorId: string;
  primaryPhysician: string;
  preferredStartAt: string | Date;
  preferredEndAt: string | Date;
  status: string;
  offeredSchedule?: string | Date | null;
  offerExpiresAt?: string | Date | null;
  reason?: string;
};

function date(value: string | Date) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "Unavailable" : parsed.toLocaleString();
}

export function WaitlistOperationsTable({ entries, ready }: { entries: WaitlistEntry[]; ready: boolean }) {
  if (!ready) return <p role="status" className="rounded-xl border border-amber-900 bg-amber-950/30 p-4 text-sm text-amber-100">The cancellation waitlist table is not provisioned. Run the operations schema migration.</p>;
  if (!entries.length) return <p className="rounded-xl border border-dashed border-dark-500 p-6 text-center text-sm text-dark-700">There are no active waitlist requests.</p>;
  return <div className="overflow-x-auto rounded-xl border border-dark-400"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-dark-300 text-xs uppercase tracking-wide text-dark-600"><tr><th className="p-3">Doctor</th><th className="p-3">Patient account</th><th className="p-3">Preferred window</th><th className="p-3">Status</th><th className="p-3">Offer</th></tr></thead><tbody>{entries.map(entry => <tr key={entry.$id} className="border-t border-dark-400"><td className="p-3">Dr. {entry.primaryPhysician}</td><td className="p-3 font-mono text-xs">{entry.userId}</td><td className="p-3 text-xs">{date(entry.preferredStartAt)}<br />to {date(entry.preferredEndAt)}</td><td className="p-3"><span className="rounded-full border border-dark-500 px-2.5 py-1 text-xs">{entry.status.replaceAll("_", " ")}</span></td><td className="p-3 text-xs">{entry.offeredSchedule ? date(entry.offeredSchedule) : entry.status === "waiting" ? "Waiting for a matching cancellation" : "—"}{entry.offerExpiresAt ? <p className="mt-1 text-dark-600">Expires {date(entry.offerExpiresAt)}</p> : null}</td></tr>)}</tbody></table></div>;
}
