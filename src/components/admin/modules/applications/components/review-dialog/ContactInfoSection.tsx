import { Link } from 'react-router';
import { Mail, Phone, MessageSquare, Clock } from 'lucide-react';
import { CONTACT_METHOD_OPTIONS, answerLabel } from '../../../../../../shared/client-profile';
import type { Application } from '../../types';
import { ReviewSection, ViewField, EditField, EditSelect, SectionProps } from './shared';
import { CONTACT_METHODS } from './reviewDialogOptions';

export function ContactInfoSection({
  isEditing,
  fv,
  updateField,
  amendedFields,
  data,
  applicant,
}: SectionProps & { applicant: Pick<Application, 'user_id' | 'user_email'> }) {
  // Every email goes by the address of the account. The application holds a
  // copy, which was typed over now and then.
  const signsInWith = applicant.user_email;
  const address = (
    <>
      <ViewField label="Email Address" value={data?.emailAddress} icon={Mail} />
      {signsInWith && signsInWith !== data?.emailAddress && (
        <p className="text-xs text-gray-500">Signs in with {signsInWith}</p>
      )}
    </>
  );
  return (
    <ReviewSection icon={Mail} title="Contact information">
      {isEditing ? (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              {address}
              <Link
                to={`/admin?module=clients&client=${encodeURIComponent(applicant.user_id)}&ctab=security`}
                className="text-xs text-primary underline-offset-4 hover:underline"
              >
                Change it on the Security tab of the client
              </Link>
            </div>
            <EditField
              label="Cellphone"
              value={fv('cellphoneNumber')}
              onChange={(v) => updateField('cellphoneNumber', v)}
              icon={Phone}
              placeholder="+27 82 123 4567"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <EditField
              label="Alternative Email"
              value={fv('alternativeEmail')}
              onChange={(v) => updateField('alternativeEmail', v)}
              type="email"
            />
            <EditField
              label="WhatsApp Number"
              value={fv('whatsappNumber')}
              onChange={(v) => updateField('whatsappNumber', v)}
              icon={MessageSquare}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <EditField
              label="Alternative Cellphone"
              value={fv('alternativeCellphone')}
              onChange={(v) => updateField('alternativeCellphone', v)}
            />
            <EditSelect
              label="Preferred Contact Method"
              value={fv('preferredContactMethod')}
              onChange={(v) => updateField('preferredContactMethod', v)}
              options={CONTACT_METHODS}
            />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-4 [&>*:last-child:nth-child(odd)]:col-span-2 md:[&>*:last-child:nth-child(odd)]:col-span-1">
          <div>{address}</div>
          {data?.alternativeEmail && (
            <ViewField
              label="Alternative Email"
              value={data.alternativeEmail}
              syncField="alternativeEmail"
            />
          )}
          <ViewField
            label="Cellphone"
            value={data?.cellphoneNumber}
            icon={Phone}
            amended={amendedFields.has('cellphoneNumber')}
            syncField="cellphoneNumber"
          />
          {data?.alternativeCellphone && (
            <ViewField
              label="Alt. Cellphone"
              value={data.alternativeCellphone}
              syncField="alternativeCellphone"
            />
          )}
          {data?.whatsappNumber && (
            <ViewField label="WhatsApp" value={data.whatsappNumber} icon={MessageSquare} />
          )}
          {data?.preferredContactMethod && (
            <ViewField
              label="Preferred Contact Method"
              value={answerLabel(CONTACT_METHOD_OPTIONS, data.preferredContactMethod)}
              syncField="preferredContactMethod"
            />
          )}
          {data?.bestTimeToContact && (
            <ViewField label="Best Time to Contact" value={data.bestTimeToContact} icon={Clock} />
          )}
        </div>
      )}
    </ReviewSection>
  );
}
