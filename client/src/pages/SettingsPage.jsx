import DeleteAccountCard from '../components/DeleteAccountCard';
import FollowUpSettingsCard from '../components/FollowUpSettingsCard';
import GmailConnectionCard from '../components/GmailConnectionCard';
import SyncCard from '../components/SyncCard';

export default function SettingsPage() {
  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <GmailConnectionCard />
      <SyncCard />
      <FollowUpSettingsCard />
      <DeleteAccountCard />
    </section>
  );
}
