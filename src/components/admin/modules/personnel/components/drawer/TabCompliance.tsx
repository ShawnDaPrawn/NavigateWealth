import { useState } from 'react';
import { Button } from '../../../../../ui/button';
import { Checkbox } from '../../../../../ui/checkbox';
import { Switch } from '../../../../../ui/switch';
import { Input } from '../../../../../ui/input';
import { Label } from '../../../../../ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '../../../../../ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../../ui/select';
import { Link, useInRouterContext } from 'react-router';
import { ChevronRight, Shield, Upload, FileText, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { FormErrorBanner } from '../../../../layout/page';
import { Personnel, type PersonnelDocument } from '../../types';
import { useUploadPersonnelDocument } from '../../hooks';
import { useCurrentUserPermissions } from '../../hooks/usePermissions';
import { personnelApi, type ComplianceDocumentType } from '../../api';

interface TabComplianceProps {
  selectedPersonnel: Personnel;
}

/**
 * The way to this person's screening record and risk reports, which are kept
 * in the Compliance module. A plain link: this module imports nothing from
 * that one.
 */
function RiskReportsCard({ personnelId }: { personnelId: string }) {
  const inRouter = useInRouterContext();
  const href = `/admin?module=compliance&tab=rmcp&rview=people&subject=staff:${encodeURIComponent(personnelId)}`;
  const className =
    'mb-4 flex min-h-[44px] items-center gap-3 rounded-lg border bg-white px-4 py-3 text-sm transition-colors hover:border-purple-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/60';
  const body = (
    <>
      <Shield className="h-4 w-4 shrink-0 text-purple-600" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <b className="block font-semibold">Risk rating and reports</b>
        <span className="block text-[13px] text-muted-foreground">
          Staff are screened under FIC Directive 8 when they join and from time to time after. The
          screening results and risk reports for this person are kept in Compliance.
        </span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </>
  );
  // Rendered on its own (outside the admin shell) there is no router to link through.
  return inRouter ? (
    <Link to={href} className={className}>
      {body}
    </Link>
  ) : (
    <a href={href} className={className}>
      {body}
    </a>
  );
}

/**
 * Fit & proper status and compliance documents. Upload stores the file in
 * private storage; opening one asks the server for a short-lived link.
 */
export function TabCompliance({ selectedPersonnel }: TabComplianceProps) {
  const { canDo } = useCurrentUserPermissions();
  const canUpload = canDo('personnel', 'edit');
  const { mutate: upload, isPending: uploading } = useUploadPersonnelDocument();
  const [uploadOpen, setUploadOpen] = useState(false);
  // Uploaded here, shown straight away (the page's record is a snapshot).
  const [added, setAdded] = useState<PersonnelDocument[]>([]);
  const documents = [...(selectedPersonnel.documents ?? []), ...added];

  const openDocument = async (doc: PersonnelDocument) => {
    try {
      const url = doc.path ? await personnelApi.documentUrl(selectedPersonnel.id, doc.id) : doc.url;
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
    } catch (error) {
      toast.error(
        `Could not open the document: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  };

  return (
    <>
      <RiskReportsCard personnelId={selectedPersonnel.id} />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Shield className="h-5 w-5 text-purple-600" aria-hidden="true" />
            Fit &amp; proper status
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex items-center justify-between rounded-lg border bg-muted/50 p-4">
            <div>
              <div className="font-medium" id="fsp-rep-label">
                FSP representative
              </div>
              <div className="text-sm text-muted-foreground">Authorised to give advice</div>
            </div>
            <Switch
              checked={selectedPersonnel.fscaStatus === 'active'}
              aria-labelledby="fsp-rep-label"
            />
          </div>

          <div className="space-y-4">
            <h4 className="text-sm font-medium">Required qualifications</h4>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex items-center justify-between rounded border p-3">
                <span className="text-sm">RE5 certificate</span>
                <Checkbox
                  checked={selectedPersonnel.qualifications?.re5}
                  aria-label="RE5 certificate"
                />
              </div>
              <div className="flex items-center justify-between rounded border p-3">
                <span className="text-sm">CFP® designation</span>
                <Checkbox
                  checked={selectedPersonnel.qualifications?.cfp}
                  aria-label="CFP® designation"
                />
              </div>
              <div className="flex items-center justify-between rounded border p-3">
                <span className="text-sm">Class of business</span>
                <Checkbox
                  checked={selectedPersonnel.qualifications?.cob}
                  aria-label="Class of business"
                />
              </div>
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <h4 className="text-sm font-medium">Compliance documents</h4>
              {canUpload && (
                <Button size="sm" variant="outline" onClick={() => setUploadOpen(true)}>
                  <Upload className="h-3 w-3" aria-hidden="true" /> Upload
                </Button>
              )}
            </div>

            <div className="space-y-2">
              {documents.map((doc) => (
                <div
                  key={doc.id}
                  className="flex items-center justify-between rounded border bg-slate-50 p-3"
                >
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-blue-500" aria-hidden="true" />
                    <span className="text-sm font-medium">{doc.name}</span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span>{new Date(doc.uploadedAt).toLocaleDateString()}</span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6"
                      aria-label={`Open document ${doc.name}`}
                      disabled={!doc.url && !doc.path}
                      onClick={() => void openDocument(doc)}
                    >
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              ))}
              {documents.length === 0 && (
                <div className="text-sm text-muted-foreground italic">No documents uploaded</div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
      {uploadOpen && (
        <UploadComplianceDocumentDialog
          open
          onOpenChange={setUploadOpen}
          submitting={uploading}
          onUpload={({ type, name, file }) =>
            upload(
              { personnelId: selectedPersonnel.id, file, name, type },
              {
                onSuccess: (doc) => {
                  setAdded((prev) => [...prev, doc]);
                  setUploadOpen(false);
                },
              },
            )
          }
        />
      )}
    </>
  );
}

const COMPLIANCE_DOCUMENT_TYPES: { value: ComplianceDocumentType; label: string }[] = [
  { value: 'qualification', label: 'Qualification' },
  { value: 'cpd', label: 'CPD certificate' },
  { value: 'identification', label: 'Identification' },
  { value: 'other', label: 'Other' },
];

const ACCEPTED_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

interface UploadComplianceDocumentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpload: (input: { type: ComplianceDocumentType; name: string; file: File }) => void;
  submitting?: boolean;
}

/** Upload compliance document (design PE-Upload): type, name, file. */
export function UploadComplianceDocumentDialog({
  open,
  onOpenChange,
  onUpload,
  submitting = false,
}: UploadComplianceDocumentDialogProps) {
  const [type, setType] = useState<ComplianceDocumentType>('qualification');
  const [name, setName] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<{ name?: string; file?: string }>({});

  const submit = () => {
    const found: { name?: string; file?: string } = {};
    if (!name.trim()) found.name = 'Enter a name for the document';
    if (!file) found.file = 'Choose a file';
    else if (!ACCEPTED_TYPES.includes(file.type)) found.file = 'Choose a PDF, JPG or PNG file';
    setErrors(found);
    if (found.name || found.file || !file) {
      document.getElementById(found.name ? 'compliance-doc-name' : 'compliance-doc-file')?.focus();
      return;
    }
    onUpload({ type, name: name.trim(), file });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!submitting) onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Upload compliance document</DialogTitle>
          <DialogDescription>
            Add a qualification or other fit &amp; proper record.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <FormErrorBanner
            count={Object.values(errors).filter(Boolean).length}
            action="upload the document"
          />
          <div className="space-y-2">
            <Label htmlFor="compliance-doc-type">Document type</Label>
            <Select value={type} onValueChange={(v) => setType(v as ComplianceDocumentType)}>
              <SelectTrigger id="compliance-doc-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {COMPLIANCE_DOCUMENT_TYPES.map((t) => (
                  <SelectItem key={t.value} value={t.value}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="compliance-doc-name">Name</Label>
            <Input
              id="compliance-doc-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={errors.name ? true : undefined}
            />
            {errors.name && <p className="text-xs text-red-600">{errors.name}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="compliance-doc-file">Choose file</Label>
            <Input
              id="compliance-doc-file"
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              aria-invalid={errors.file ? true : undefined}
            />
            <p className="text-xs text-muted-foreground">PDF, JPG or PNG</p>
            {errors.file && <p className="text-xs text-red-600">{errors.file}</p>}
          </div>
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button type="button" disabled={submitting} onClick={submit}>
            {submitting ? 'Uploading…' : 'Upload'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
