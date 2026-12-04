import GmailConnectionCard from '../components/GmailConnectionCard';

export default function SettingsPage() {
  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <GmailConnectionCard />
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-500">
        Sync now, follow-up reminders and account deletion are coming in Milestones 5–6.
      </div>
    </section>
  );
}
