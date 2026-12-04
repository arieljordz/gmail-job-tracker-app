import GmailConnectionCard from '../components/GmailConnectionCard';
import SyncCard from '../components/SyncCard';

export default function SettingsPage() {
  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <GmailConnectionCard />
      <SyncCard />
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-500">
        Follow-up reminders and account deletion are coming in Milestone 6.
      </div>
    </section>
  );
}
