import { useState } from 'react';
import { Avatar, AvatarFallback } from '../ui/avatar';
import { ImageWithFallback } from '../shared/ImageWithFallback';
import { useAuth } from '../auth/AuthContext';
import { Mail, Phone } from 'lucide-react';

import { COMPANY, FOUNDER } from '@/config/companyFacts';
import { getOptimizedImageUrl } from '../../utils/optimizedImages';
import { AdviserQuickActionDialogs } from './AdviserQuickActionDialogs';
import { H1, H2, LEDE, PAGE } from '../portal/ui/nw';

export function MyAdviserPage() {
  const { user } = useAuth();
  const [scheduleMeetingOpen, setScheduleMeetingOpen] = useState(false);
  const [messageAdviserOpen, setMessageAdviserOpen] = useState(false);
  const [selectedTimeSlots, setSelectedTimeSlots] = useState<string[]>([]);
  const [meetingPurpose, setMeetingPurpose] = useState('');
  const [messageContent, setMessageContent] = useState('');

  // Navigate Wealth is founder-led: an assigned client's adviser is the
  // founder. Every detail comes from companyFacts — this page used to show a
  // made-up adviser profile (with invented credentials, ratings, an office the
  // firm does not have, and mock meetings and messages) to every approved client.
  const isAdviserAssigned = Boolean(user?.adviserAssigned);
  const adviserData = {
    name: FOUNDER.name,
    title: `${FOUNDER.title}, ${COMPANY.tradingName}`,
    photo: getOptimizedImageUrl(FOUNDER.imageKey, 480, 'webp'),
    email: COMPANY.email,
    phone: COMPANY.phone.display,
    phoneHref: COMPANY.phone.tel,
    location: COMPANY.office,
    specializations: [
      'Financial Planning',
      'Retirement Planning',
      'Investment Management',
      'Risk Management',
      'Estate Planning',
      'Medical Aid',
    ],
    languages: [...COMPANY.languages],
    officeHours: COMPANY.officeHours.label,
    bio: FOUNDER.note[1],
  };

  // Every hour of next week, Monday to Friday
  const generateTimeSlots = () => {
    const slots: string[] = [];
    const monday = new Date();
    monday.setDate(monday.getDate() + ((8 - monday.getDay()) % 7 || 7));

    for (let i = 0; i < 5; i++) {
      const date = new Date(monday);
      date.setDate(date.getDate() + i);

      const times = ['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00'];
      times.forEach((time) => {
        const slot = `${date.toLocaleDateString('en-ZA', { weekday: 'long', month: 'short', day: 'numeric' })} at ${time}`;
        slots.push(slot);
      });
    }
    return slots;
  };

  const timeSlots = generateTimeSlots();

  const handleTimeSlotToggle = (slot: string) => {
    setSelectedTimeSlots((prev) => {
      if (prev.includes(slot)) {
        return prev.filter((s) => s !== slot);
      } else if (prev.length < 3) {
        return [...prev, slot];
      }
      return prev;
    });
  };

  // Requests go to the firm's mailbox through the client's own email app, so
  // nothing claims to have been sent when it has not.
  const openEmail = (subject: string, body: string) => {
    window.location.href = `mailto:${COMPANY.email}?subject=${encodeURIComponent(
      subject,
    )}&body=${encodeURIComponent(body)}`;
  };

  const handleScheduleMeeting = () => {
    if (selectedTimeSlots.length === 3 && meetingPurpose) {
      openEmail(
        'Meeting request',
        `Purpose: ${meetingPurpose}\n\nPreferred times:\n${selectedTimeSlots
          .map((slot) => `- ${slot}`)
          .join('\n')}`,
      );
      setScheduleMeetingOpen(false);
      setSelectedTimeSlots([]);
      setMeetingPurpose('');
    }
  };

  const handleSendMessage = () => {
    if (messageContent.trim()) {
      openEmail('Message for my adviser', messageContent.trim());
      setMessageAdviserOpen(false);
      setMessageContent('');
    }
  };

  const initials = adviserData.name
    .split(' ')
    .map((n) => n[0])
    .join('');

  return (
    <div className="min-h-full">
      <div className={PAGE}>
        <header className="flex min-w-0 flex-col gap-1.5">
          <h1 className={H1}>My adviser</h1>
          <p className={LEDE}>Who looks after your plan, and how to reach them.</p>
        </header>

        {!isAdviserAssigned ? (
          <section aria-labelledby="adviser-pending" className="ds-card min-w-0 overflow-hidden">
            <div className="ds-card-h">
              <div className="min-w-0">
                <h2 id="adviser-pending" className="ds-h2">
                  Your adviser is being assigned
                </h2>
                <p className="ds-meta">
                  Usually within 24 to 48 hours of your account being approved
                </p>
              </div>
            </div>
            <p className="px-5 py-4 text-[14px] leading-[21px] text-nw-text">
              You have not been assigned a financial adviser yet. One will be allocated to you
              shortly, and their details will show here.
            </p>
          </section>
        ) : (
          <div className="grid grid-cols-1 items-start gap-4 sm:gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
            <section aria-labelledby="adviser-name" className="ds-card min-w-0 overflow-hidden">
              <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:gap-6 sm:p-6">
                <Avatar className="size-20 shrink-0">
                  <ImageWithFallback
                    src={adviserData.photo}
                    alt={adviserData.name}
                    className="size-full object-cover"
                  />
                  <AvatarFallback className="bg-nw-violet-tint text-xl text-nw-violet">
                    {initials}
                  </AvatarFallback>
                </Avatar>
                <div className="flex min-w-0 flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 id="adviser-name" className={H2}>
                      {adviserData.name}
                    </h2>
                    <span className="ds-pill info">Your adviser</span>
                  </div>
                  <p className="ds-meta">{adviserData.title}</p>
                  <p className="mt-2 text-[14px] leading-[22px] text-nw-text">{adviserData.bio}</p>
                </div>
              </div>
              <dl className="grid grid-cols-1 border-t border-nw-line-soft sm:grid-cols-2 [&>div]:border-nw-line-soft [&>div]:px-5 [&>div]:py-3.5 sm:[&>div]:px-6 [&>div+div]:border-t sm:[&>div:nth-child(2)]:border-t-0 sm:[&>div:nth-child(even)]:border-l">
                {[
                  ['Regulation', `FSCA-authorised FSP ${COMPANY.fspNumber}`],
                  ['Office', adviserData.location],
                  ['Office hours', adviserData.officeHours],
                  ['Languages', adviserData.languages.join(' and ')],
                ].map(([label, value]) => (
                  <div key={label} className="flex min-w-0 flex-col gap-0.5">
                    <dt className="text-[11px] font-semibold uppercase leading-4 tracking-[0.12em] text-nw-muted">
                      {label}
                    </dt>
                    <dd className="text-[14px] text-nw-ink">{value}</dd>
                  </div>
                ))}
                <div className="flex min-w-0 flex-col gap-0.5 sm:col-span-2 sm:!border-l-0">
                  <dt className="text-[11px] font-semibold uppercase leading-4 tracking-[0.12em] text-nw-muted">
                    What we look at with you
                  </dt>
                  <dd className="text-[14px] text-nw-ink">
                    {adviserData.specializations.join(', ')}
                  </dd>
                </div>
              </dl>
            </section>

            <aside aria-label="Reach your adviser" className="grid min-w-0 gap-4 sm:gap-5">
              <section aria-labelledby="adviser-reach" className="ds-card min-w-0 overflow-hidden">
                <div className="ds-card-h">
                  <div className="min-w-0">
                    <h2 id="adviser-reach" className="ds-h2">
                      Reach us
                    </h2>
                    <p className="ds-meta">{adviserData.officeHours}</p>
                  </div>
                </div>
                <ul className="divide-y divide-nw-line-soft">
                  <li>
                    <a
                      href={adviserData.phoneHref}
                      className="flex min-h-[44px] items-center gap-3 px-5 py-3 hover:bg-nw-paper-3"
                    >
                      <Phone aria-hidden="true" className="size-4 shrink-0 text-nw-muted" />
                      <span className="flex min-w-0 flex-col">
                        <span className="text-[14px] font-semibold text-nw-ink">
                          {adviserData.phone}
                        </span>
                        <span className="ds-meta">Office line</span>
                      </span>
                    </a>
                  </li>
                  <li>
                    <a
                      href={`mailto:${adviserData.email}`}
                      className="flex min-h-[44px] items-center gap-3 px-5 py-3 hover:bg-nw-paper-3"
                    >
                      <Mail aria-hidden="true" className="size-4 shrink-0 text-nw-muted" />
                      <span className="flex min-w-0 flex-col">
                        <span className="text-[14px] font-semibold text-nw-ink wrap-anywhere">
                          {adviserData.email}
                        </span>
                        <span className="ds-meta">Email</span>
                      </span>
                    </a>
                  </li>
                </ul>
                <div className="flex flex-col gap-2 border-t border-nw-line-soft p-5">
                  <AdviserQuickActionDialogs
                    adviserData={adviserData}
                    scheduleMeetingOpen={scheduleMeetingOpen}
                    setScheduleMeetingOpen={setScheduleMeetingOpen}
                    messageAdviserOpen={messageAdviserOpen}
                    setMessageAdviserOpen={setMessageAdviserOpen}
                    timeSlots={timeSlots}
                    selectedTimeSlots={selectedTimeSlots}
                    handleTimeSlotToggle={handleTimeSlotToggle}
                    meetingPurpose={meetingPurpose}
                    setMeetingPurpose={setMeetingPurpose}
                    messageContent={messageContent}
                    setMessageContent={setMessageContent}
                    handleScheduleMeeting={handleScheduleMeeting}
                    handleSendMessage={handleSendMessage}
                  />
                </div>
              </section>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}

export default MyAdviserPage;
