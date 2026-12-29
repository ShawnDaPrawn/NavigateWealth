import { useState, useEffect, useCallback } from 'react';
import { Button } from '../../../../ui/button';
import { Input } from '../../../../ui/input';
import { Label } from '../../../../ui/label';
import { Textarea } from '../../../../ui/textarea';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../../../ui/card';
import { Loader2, ChevronLeft, Save, Globe, Mail, Phone, Building } from 'lucide-react';
import { communicationApi } from '../api';
import { EmailFooterSettings } from '../types';
import { toast } from 'sonner';
import { ErrorState } from '../../../layout/page';
import { useUnfinishedWork } from '../../../../shared/unsaved-changes';

interface GlobalFooterEditorProps {
  onBack: () => void;
}

export function GlobalFooterEditor({ onBack }: GlobalFooterEditorProps) {
  const [settings, setSettings] = useState<EmailFooterSettings | null>(null);
  // As it is stored. Every edit makes a new object, so the two differ from then on.
  const [stored, setStored] = useState<EmailFooterSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const data = await communicationApi.getFooterSettings();
      // The address is stored with HTML breaks and typed with new lines.
      const shown = { ...data, address: (data.address ?? '').replace(/<br\s*\/?>/gi, '\n') };
      setSettings(shown);
      setStored(shown);
    } catch (error) {
      toast.error('Failed to load footer settings');
      console.error(error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSave = async () => {
    if (!settings) return;
    setSaving(true);
    try {
      // Convert newlines to HTML breaks for storage/email rendering
      const settingsToSave = {
        ...settings,
        address: settings.address.replace(/\n/g, '<br />'),
      };

      await communicationApi.saveFooterSettings(settingsToSave);
      setStored(settings);
      toast.success('Footer settings saved successfully');
    } catch (error) {
      toast.error('Failed to save footer settings');
      console.error(error);
    } finally {
      setSaving(false);
    }
  };

  const { leave, leaveDialog } = useUnfinishedWork({
    unfinished: settings !== stored,
    message:
      'What you changed in the footer is not saved, and is lost when you leave. To keep it, stay and choose Save changes.',
  });

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-primary mb-2" />
        <p className="text-muted-foreground">Loading settings...</p>
      </div>
    );
  }

  const backLink = (
    <button
      type="button"
      onClick={() => leave(onBack)}
      className="inline-flex w-fit items-center gap-1 rounded text-sm text-nw-text-2 hover:text-nw-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
    >
      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      Back to transactional emails
    </button>
  );

  // Never an empty form here: saving it would replace the footer of every email.
  if (!settings) {
    return (
      <div className="space-y-4">
        {backLink}
        <ErrorState
          title="The footer could not be loaded"
          description="It is still stored as it was."
          onRetry={() => void loadSettings()}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2">
        <div>{backLink}</div>
        <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-end sm:justify-between border-b pb-6 mt-2">
          <div>
            <h1 className="text-[26px] leading-tight font-semibold tracking-tight text-nw-ink">
              Global email footer
            </h1>
            <p className="text-muted-foreground mt-1">
              Manage the footer information displayed on all outgoing emails
            </p>
          </div>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <Save className="h-4 w-4 mr-2" />
            )}
            Save changes
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <Building className="h-5 w-5 text-primary" />
                Company Details
              </CardTitle>
              <CardDescription>Basic information about your organization</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label>Company Name</Label>
                <Input
                  value={settings.companyName}
                  onChange={(e) => setSettings({ ...settings, companyName: e.target.value })}
                  placeholder="e.g. Navigate Wealth"
                />
              </div>

              <div className="space-y-2">
                <Label>Physical Address</Label>
                <Textarea
                  value={settings.address}
                  onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                  placeholder="Enter physical address (one line per row)"
                  className="min-h-[100px] text-sm"
                />
                <p className="text-xs text-muted-foreground">
                  Enter the address exactly as you want it to appear. Line breaks will be preserved.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Contact Email</Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      value={settings.contactEmail}
                      onChange={(e) => setSettings({ ...settings, contactEmail: e.target.value })}
                      className="pl-9"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Contact Phone</Label>
                  <div className="relative">
                    <Phone className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      value={settings.contactPhone}
                      onChange={(e) => setSettings({ ...settings, contactPhone: e.target.value })}
                      className="pl-9"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <Label>Copyright Text</Label>
                <Input
                  value={settings.copyrightText}
                  onChange={(e) => setSettings({ ...settings, copyrightText: e.target.value })}
                  placeholder="© {{Year}} Navigate Wealth. All rights reserved."
                />
                <p className="text-xs text-muted-foreground">
                  Use <code>{'{{Year}}'}</code> to insert current year.
                </p>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <Globe className="h-5 w-5 text-primary" />
                Social Media Links
              </CardTitle>
              <CardDescription>
                Links to your social media profiles. Leave empty to hide.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label>LinkedIn URL</Label>
                <Input
                  value={settings.socialLinks?.linkedin || ''}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      socialLinks: { ...settings.socialLinks, linkedin: e.target.value },
                    })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>Instagram URL</Label>
                <Input
                  value={settings.socialLinks?.instagram || ''}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      socialLinks: { ...settings.socialLinks, instagram: e.target.value },
                    })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>Facebook URL</Label>
                <Input
                  value={settings.socialLinks?.facebook || ''}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      socialLinks: { ...settings.socialLinks, facebook: e.target.value },
                    })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>X URL</Label>
                <Input
                  value={settings.socialLinks?.twitter || ''}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      socialLinks: { ...settings.socialLinks, twitter: e.target.value },
                    })
                  }
                />
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
      {leaveDialog}
    </div>
  );
}
