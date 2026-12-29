import { useState } from 'react';
import { Button } from '../../../../../ui/button';
import { Badge } from '../../../../../ui/badge';
import { Checkbox } from '../../../../../ui/checkbox';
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
import { FSCA_STATUS_COLORS, FSCA_STATUS_LABELS } from '../../constants';
import {
  Personnel,
  type FSCAStatus,
  type PersonnelDocument,
  type PersonnelQualifications,
} from '../../types';
import { useUpdatePersonnel, useUploadPersonnelDocument } from '../../hooks';
import { useCurrentUserPermissions } from '../../hooks/usePermissions';
import { personnelApi, type ComplianceDocumentType } from '../../api';
import { openDocument } from '../../../../../../utils/platform/openDocument';
import { formatDay } from '../../../../../../shared/formatting/format';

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

const FSCA_STATUSES = Object.keys(FSCA_STATUS_LABELS) as FSCAStatus[];

type QualificationKey = 're5' | 'cfp' | 'cob';

const QUALIFICATIONS: { key: QualificationKey; label: string }[] = [
  { key: 're5', label: 'RE5 certificate' },
  { key: 'cfp', label: 'CFP® designation' },
  { key: 'cob', label: 'Class of business' },
];

/**
 * Fit & proper status and compliance documents. Upload stores the file in
 * private storage; opening one asks the server for a short-lived link.
 */
export function TabCompliance({ selectedPersonnel }: TabComplianceProps) {
  const { canDo } = useCurrentUserPermissions();
  const canEdit = canDo('personnel', 'edit');
  const { mutate: upload, isPending: uploading } = useUploadPersonnelDocument();
  const [uploadOpen, setUploadOpen] = useState(false);
  // Uploaded here: shown until the refreshed record has it too.
  const [added, setAdded] = useState<PersonnelDocument[]>([]);
  const stored = selectedPersonnel.documents ?? [];
  const documents = [...stored, ...added.filter((doc) => !stored.some((d) => d.id === doc.id))];
  const { mutate: save, isPending: saving } = useUpdatePersonnel();
  const [fscaStatus, setFscaStatus] = useState(selectedPersonnel.fscaStatus);
  const [qualifications, setQualifications] = useState<PersonnelQualifications>({
    re5: false,
    cfp: false,
    cob: false,
    ...selectedPersonnel.qualifications,
  });
  // The status and a tick are stored at once, and go back when they could not be.
  const recordFscaStatus = (next: FSCAStatus) => {
    setFscaStatus(next);
    save(
      { id: selectedPersonnel.id, fscaStatus: next },
      { onError: () => setFscaStatus(fscaStatus) },
    );
  };
  const setQualification = (key: QualificationKey, held: boolean) => {
    const next = { ...qualifications, [key]: held };
    setQualifications(next);
    save(
      { id: selectedPersonnel.id, qualifications: next },
      { onError: () => setQualifications(qualifications) },
    );
  };

  const openStored = async (doc: PersonnelDocument) => {
    try {
      await openDocument(async () => {
        const url = doc.path
          ? await personnelApi.documentUrl(selectedPersonnel.id, doc.id)
          : doc.url;
        if (!url) throw new Error('the file was not stored');
        return url;
      }, doc.name);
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
              <div id="fsca-status-label" className="font-medium">
                FSP representative
              </div>
              <div className="text-sm text-muted-foreground">Authorised to give advice</div>
            </div>
            {canEdit ? (
              <Select
                value={fscaStatus ?? ''}
                onValueChange={(next) => recordFscaStatus(next as FSCAStatus)}
                disabled={saving}
              >
                <SelectTrigger aria-labelledby="fsca-status-label" className="w-44 bg-white">
                  <SelectValue placeholder="Not recorded" />
                </SelectTrigger>
                <SelectContent>
                  {FSCA_STATUSES.map((status) => (
                    <SelectItem key={status} value={status}>
                      {FSCA_STATUS_LABELS[status]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Badge
                variant="outline"
                className={fscaStatus ? FSCA_STATUS_COLORS[fscaStatus] : undefined}
              >
                {fscaStatus ? FSCA_STATUS_LABELS[fscaStatus] : 'Not recorded'}
              </Badge>
            )}
          </div>

          <div className="space-y-4">
            <h4 className="text-sm font-medium">Required qualifications</h4>
            <div className="grid gap-4 sm:grid-cols-2">
              {QUALIFICATIONS.map(({ key, label }) => (
                <div key={key} className="flex items-center justify-between rounded border p-3">
                  <span className="text-sm">{label}</span>
                  <Checkbox
                    checked={qualifications[key]}
                    onCheckedChange={(checked) => setQualification(key, checked === true)}
                    disabled={!canEdit || saving}
                    aria-label={label}
                  />
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <h4 className="text-sm font-medium">Compliance documents</h4>
              {canEdit && (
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
                    <span>{formatDay(doc.uploadedAt)}</span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6"
                      aria-label={`Open document ${doc.name}`}
                      disabled={!doc.url && !doc.path}
                      onClick={() => void openStored(doc)}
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
  const [tried, setTried] = useState(false);

  const missing: { name?: string; file?: string } = {};
  if (!name.trim()) missing.name = 'Enter a name for the document';
  if (!file) missing.file = 'Choose a file';
  else if (!ACCEPTED_TYPES.includes(file.type)) missing.file = 'Choose a PDF, JPG or PNG file';
  // Said from the first try on, and only for as long as it is true.
  const errors = tried ? missing : {};

  const submit = () => {
    setTried(true);
    if (missing.name || missing.file || !file) {
      document
        .getElementById(missing.name ? 'compliance-doc-name' : 'compliance-doc-file')
        ?.focus();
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
            {submitting ? 'Uploading' : 'Upload'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
