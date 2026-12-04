export default function PlaceholderPage({ title, description, milestone }) {
  return (
    <section>
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <div className="mt-6 rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
        <p className="text-slate-600">{description}</p>
        <p className="mt-2 text-sm text-slate-400">Coming in Milestone {milestone}.</p>
      </div>
    </section>
  );
}
