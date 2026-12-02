import { useState } from 'react';
import { useSettings } from '@/hooks/useSettings';
import { PrimaryButton } from '@/components/ui/PrimaryButton';

const possessive = (name: string): string =>
  name.toLowerCase().endsWith('s') ? `${name}'` : `${name}'s`;

export function ReportSettingsCard() {
  const { settings, saveName } = useSettings();
  // null means "not edited yet", so the field shows the saved name even if
  // it finishes loading late.
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const value = draft ?? settings.displayName;
  const trimmed = value.trim();
  const changed = trimmed !== settings.displayName;

  const handleSave = async () => {
    if (saving || !changed) return;
    setSaving(true);
    setMessage(null);
    try {
      await saveName(trimmed);
      setDraft(null);
      setMessage({ ok: true, text: 'Saved' });
    } catch {
      setMessage({ ok: false, text: 'Could not save. Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-ink-100 bg-white p-4 shadow-card">
      <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-ink-400">
        Name on reports
      </label>
      <input
        value={value}
        onChange={(e) => {
          setDraft(e.target.value);
          setMessage(null);
        }}
        maxLength={60}
        placeholder="Your full name"
        className="h-12 w-full rounded-2xl border border-ink-200 bg-white px-4 text-sm text-ink-900 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
      />
      <p className="mt-1.5 text-xs text-ink-400">
        {trimmed
          ? `Your duty PDF will start with “${possessive(trimmed)} Duty”.`
          : 'Shown at the top of your duty PDF, for example “Sagar Patel’s Duty”.'}
      </p>
      {message && (
        <p className={`mt-1.5 text-xs ${message.ok ? 'text-success-600' : 'text-danger-600'}`}>
          {message.text}
        </p>
      )}
      <div className="mt-3">
        <PrimaryButton
          size="md"
          fullWidth
          onClick={handleSave}
          loading={saving}
          disabled={saving || !changed}
        >
          Save Name
        </PrimaryButton>
      </div>
    </div>
  );
}