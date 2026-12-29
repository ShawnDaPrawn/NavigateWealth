import React, { useState, useEffect, Suspense } from 'react';
import { Link } from 'react-router';
import { SEO, createWebPageSchema } from '../seo/SEO';
import { getSEOData } from '../seo/seo-config';
import { Button } from '../ui/button';
import { Card, CardContent } from '../ui/card';
import { Badge } from '../ui/badge';
import { Linkedin, Mail, ArrowRight, Loader2 } from 'lucide-react';
import { OptimizedImage } from '../shared/OptimizedImage';
import { ResponsiveImage } from '../shared/ResponsiveImage';
import { projectId, publicAnonKey } from '../../utils/supabase/info';
import { COMPANY, FOUNDER } from '@/config/companyFacts';
import { SITE_DESIGN } from '../../site/design';

const NavigatorTeamPage = React.lazy(() =>
  import('../../site/pages/NavigatorTeamPage').then((m) => ({ default: m.NavigatorTeamPage })),
);

// ============================================================================
// Types
// ============================================================================

interface TeamMember {
  id: string;
  name: string;
  title: string;
  credentials: string;
  bio: string;
  specialties: string[];
  image: string;
  linkedinUrl?: string;
  email?: string;
  sortOrder: number;
}

async function fetchTeamMembers(): Promise<TeamMember[]> {
  try {
    const res = await fetch(
      `https://${projectId}.supabase.co/functions/v1/make-server-91ed8379/publications/team`,
      { headers: { Authorization: `Bearer ${publicAnonKey}` } },
    );
    const json = await res.json();
    if (json.success && Array.isArray(json.data) && json.data.length > 0) {
      return json.data;
    }
  } catch (err) {
    console.error('Failed to fetch team members from API:', err);
  }
  return [];
}

/**
 * Navigate Wealth is founder-led, so the founder is always shown — from
 * companyFacts, not the API — and the page never claims a team it does not
 * name. Anyone added later through the admin Team manager appears below.
 */
function FounderProfile() {
  return (
    <Card className="border border-gray-100 shadow-lg overflow-hidden">
      <CardContent className="p-0">
        <div className="grid md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="bg-gray-100 aspect-square md:aspect-auto">
            <ResponsiveImage
              imageKey={FOUNDER.imageKey}
              alt={`${FOUNDER.name}, ${FOUNDER.title} of ${COMPANY.tradingName}`}
              className="w-full h-full object-cover"
              sizes="(min-width: 768px) 40vw, 100vw"
              width={1254}
              height={1254}
              loading="eager"
              fetchPriority="high"
            />
          </div>
          <div className="p-8 lg:p-10 flex flex-col justify-center space-y-4">
            <div>
              <h2 className="text-2xl font-semibold text-black">{FOUNDER.name}</h2>
              <p className="text-purple-600 font-medium">
                {FOUNDER.title}, {COMPANY.tradingName}
              </p>
            </div>
            <p className="text-gray-600 leading-relaxed">{FOUNDER.note[0]}</p>
            <p className="text-gray-600 leading-relaxed">{FOUNDER.note[1]}</p>
            <div>
              <Button className="bg-purple-600 hover:bg-purple-700 text-white" asChild>
                <Link to="/about#founder">
                  Read the full note from {FOUNDER.name.split(' ')[0]}
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ============================================================================
// Component
// ============================================================================

/**
 * The Team page. The build's design switch picks the layout; both show the
 * founder from companyFacts and anyone published through the admin Team
 * manager (the publications/team endpoint).
 */
export function TeamPage() {
  if (SITE_DESIGN === 'navigator') {
    return (
      <Suspense fallback={<div className="min-h-screen" aria-busy="true" />}>
        <NavigatorTeamPage />
      </Suspense>
    );
  }
  return <LegacyTeamPage />;
}

function LegacyTeamPage() {
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetchTeamMembers().then((members) => {
      if (!cancelled) {
        const founderName = FOUNDER.name.toLowerCase();
        setTeamMembers(members.filter((m) => m.name?.trim().toLowerCase() !== founderName));
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="min-h-screen">
      <SEO
        {...getSEOData('team')}
        structuredData={createWebPageSchema(
          getSEOData('team').title,
          getSEOData('team').description,
          getSEOData('team').canonicalUrl,
        )}
      />
      {/* Hero Section */}
      <section className="relative overflow-hidden bg-[#111827]" aria-label="Hero">
        <div className="absolute inset-0 bg-gradient-to-b from-[#111827] via-[#161b33] to-[#111827] pointer-events-none" />
        <div
          className="absolute top-0 right-0 w-[600px] h-[600px] rounded-full opacity-20 pointer-events-none"
          style={{
            background: 'radial-gradient(circle, rgba(109,40,217,0.25) 0%, transparent 70%)',
          }}
        />

        <div className="relative z-10 max-w-screen-xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col items-center text-center py-20 lg:py-28">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/[0.06] border border-white/[0.08] mb-8">
              <span className="text-[12px] font-medium text-gray-400 tracking-wide">
                Founder-led practice
              </span>
            </div>

            <div className="max-w-3xl space-y-5">
              <h1 className="!text-[clamp(2rem,5vw,3.5rem)] !font-extrabold !leading-[1.1] text-white tracking-tight">
                Meet Our{' '}
                <span className="bg-gradient-to-r from-purple-400 to-violet-300 bg-clip-text text-transparent">
                  Founder
                </span>
              </h1>
              <p className="text-gray-400 text-base sm:text-lg max-w-2xl mx-auto leading-relaxed">
                {COMPANY.tradingName} is a founder-led practice. {FOUNDER.name} founded the firm in{' '}
                {COMPANY.foundedYear} and works with clients directly.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Founder, then anyone added through the admin Team manager */}
      <section className="py-20 px-4 bg-white">
        <div className="max-w-7xl mx-auto space-y-12">
          <div className="max-w-5xl mx-auto">
            <FounderProfile />
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-purple-500" />
            </div>
          ) : teamMembers.length === 0 ? null : (
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
              {teamMembers.map((member, index) => (
                <Card
                  key={member.id}
                  className="border border-gray-100 hover:shadow-lg transition-shadow"
                >
                  <CardContent className="p-6 space-y-4">
                    <div className="text-center space-y-4">
                      <div className="w-24 h-24 mx-auto rounded-full overflow-hidden">
                        <OptimizedImage
                          src={member.image}
                          alt={member.name}
                          width={200}
                          height={200}
                          preset="avatar"
                          loading={index < 3 ? 'eager' : 'lazy'}
                          fetchpriority={index < 3 ? 'high' : 'auto'}
                        />
                      </div>
                      <div>
                        <h3 className="text-xl font-semibold text-black">{member.name}</h3>
                        <p className="text-purple-600 font-medium">{member.title}</p>
                        <p className="text-sm text-gray-500">{member.credentials}</p>
                      </div>
                    </div>

                    <p className="text-gray-600 text-sm leading-relaxed whitespace-pre-line">
                      {member.bio}
                    </p>

                    {Array.isArray(member.specialties) && member.specialties.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="font-medium text-black text-sm">Specialties:</h4>
                        <div className="flex flex-wrap gap-1">
                          {member.specialties.map((specialty, specialtyIndex) => (
                            <Badge
                              key={specialtyIndex}
                              variant="secondary"
                              className="text-xs bg-purple-50 text-purple-600"
                            >
                              {specialty}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="flex justify-center space-x-3 pt-2">
                      {member.linkedinUrl ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-gray-600 hover:text-purple-600"
                          asChild
                        >
                          <a href={member.linkedinUrl} target="_blank" rel="noopener noreferrer">
                            <Linkedin className="h-4 w-4" />
                          </a>
                        </Button>
                      ) : (
                        <Button
                          aria-label={`${member.name} on LinkedIn`}
                          variant="ghost"
                          size="sm"
                          className="text-gray-600 hover:text-purple-600"
                        >
                          <Linkedin className="h-4 w-4" />
                        </Button>
                      )}
                      {member.email ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-gray-600 hover:text-purple-600"
                          asChild
                        >
                          <a href={`mailto:${member.email}`}>
                            <Mail className="h-4 w-4" />
                          </a>
                        </Button>
                      ) : (
                        <Button
                          aria-label={`Email ${member.name}`}
                          variant="ghost"
                          size="sm"
                          className="text-gray-600 hover:text-purple-600"
                        >
                          <Mail className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Our Approach */}
      <section className="py-20 px-4 bg-gray-50">
        <div className="max-w-4xl mx-auto text-center">
          <h2 className="text-4xl font-bold text-black mb-8">How We Work</h2>
          <p className="text-xl text-gray-600 mb-12 leading-relaxed">
            As a founder-led practice, we keep advice personal and joined-up, with solutions that
            address all aspects of your financial life.
          </p>

          <div className="grid md:grid-cols-3 gap-8 mb-12">
            {[
              {
                title: 'Direct Access',
                description:
                  'You deal directly with the person advising you, from first meeting on.',
              },
              {
                title: 'Continuous Education',
                description: 'We stay current with market trends and regulatory changes.',
              },
              {
                title: 'Client-Centric Focus',
                description:
                  'Every decision is made with your best interests as our primary consideration.',
              },
            ].map((approach, index) => (
              <div key={index} className="text-center space-y-3">
                <h3 className="text-lg font-semibold text-black">{approach.title}</h3>
                <p className="text-gray-600">{approach.description}</p>
              </div>
            ))}
          </div>

          <Button
            size="lg"
            className="bg-purple-600 hover:bg-purple-700 text-white px-8 py-3"
            asChild
          >
            <Link to="/contact">
              Schedule a Meeting
              <ArrowRight className="ml-2 h-5 w-5" />
            </Link>
          </Button>
        </div>
      </section>
    </div>
  );
}

export default TeamPage;
