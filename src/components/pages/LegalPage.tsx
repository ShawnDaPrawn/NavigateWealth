import React, { Suspense, useEffect, useState, useMemo } from 'react';
import { Link, useSearchParams, useLocation } from 'react-router';
import { SEO, createWebPageSchema } from '../seo/SEO';
import { getSEOData } from '../seo/seo-config';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { FileText, Shield, Scale, Archive, Mail, Phone, Eye } from 'lucide-react';
import { SITE_DESIGN } from '../../site/design';

const NavigatorLegalPage = React.lazy(() =>
  import('../../site/pages/NavigatorLegalPage').then((m) => ({
    default: m.NavigatorLegalPage,
  })),
);

// ============================================================================
// TYPES
// ============================================================================

interface LegalDocument {
  name: string;
  id: string; // slug
}

// ============================================================================
// LEGAL PAGE
// ============================================================================

/**
 * The Legal & Compliance hub (/legal). The build's design switch picks the
 * layout; both list the same documents and keep the same `?section=` tabs, so
 * the footer's deep links land on the right section whichever design is live.
 */
export function LegalPage() {
  if (SITE_DESIGN === 'navigator') {
    return (
      <Suspense fallback={<div className="min-h-screen" aria-busy="true" />}>
        <NavigatorLegalPage />
      </Suspense>
    );
  }
  return <LegacyLegalPage />;
}

function LegacyLegalPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const [activeTab, setActiveTab] = useState('legal-notices');

  // Valid tab values
  const validTabs = useMemo(
    () => ['legal-notices', 'privacy-data-protection', 'regulatory-disclosures', 'other'],
    [],
  );

  // Handle URL parameters for direct navigation
  useEffect(() => {
    const section = searchParams.get('section');
    if (section && validTabs.includes(section)) {
      setActiveTab(section);
    } else if (section) {
      setSearchParams({ section: 'legal-notices' });
      setActiveTab('legal-notices');
    } else {
      setActiveTab('legal-notices');
    }
  }, [searchParams, setSearchParams, validTabs]);

  // Scroll to top when tab changes via URL
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [location.search]);

  const handleTabChange = (value: string) => {
    setActiveTab(value);
    setSearchParams({ section: value }, { replace: true });
  };

  // Document list component
  const DocumentList = ({ documents }: { documents: LegalDocument[] }) => (
    <div className="divide-y divide-gray-100">
      {documents.map((doc) => {
        return (
          <div
            key={doc.id}
            className="flex items-center justify-between py-4 first:pt-0 last:pb-0 group hover:bg-gray-50/50 -mx-6 px-6 rounded-lg transition-colors"
          >
            <span className="text-gray-900 font-medium">{doc.name}</span>
            <div className="flex items-center gap-2 ml-4 shrink-0">
              <Button
                asChild
                variant="outline"
                size="sm"
                className="text-gray-600 hover:text-purple-600 hover:border-purple-200 hover:bg-purple-50"
              >
                <Link to={`/legal/${doc.id}`}>
                  <Eye className="h-4 w-4 mr-2" />
                  Read
                </Link>
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="min-h-screen bg-gray-50">
      <SEO
        {...getSEOData('legal')}
        structuredData={createWebPageSchema(
          getSEOData('legal').title,
          getSEOData('legal').description,
          getSEOData('legal').canonicalUrl,
        )}
      />
      <div className="max-w-screen-2xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        {/* Page Header */}
        <div className="text-center mb-12">
          <Badge className="bg-purple-100 text-purple-600 mb-6">Legal Information</Badge>
          <h1 className="text-black mb-6 font-bold text-[32px]">Legal & Compliance</h1>
          <p className="text-gray-600 max-w-3xl mx-auto text-lg">
            We are committed to transparency and regulatory compliance. Review our legal documents,
            privacy policies, and regulatory disclosures to understand how we protect your interests
            and comply with financial services regulations.
          </p>
        </div>

        {/* Tabbed Content */}
        <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
          <TabsList className="grid w-full grid-cols-4 mb-8 bg-white border border-gray-200">
            <TabsTrigger
              value="legal-notices"
              className="flex items-center space-x-2 data-[state=active]:bg-purple-600 data-[state=active]:text-white"
            >
              <Scale className="h-4 w-4" />
              <span className="hidden sm:inline">Legal Notices</span>
              <span className="sm:hidden">Legal</span>
            </TabsTrigger>
            <TabsTrigger
              value="privacy-data-protection"
              className="flex items-center space-x-2 data-[state=active]:bg-purple-600 data-[state=active]:text-white"
            >
              <Shield className="h-4 w-4" />
              <span className="hidden sm:inline">Privacy & Data</span>
              <span className="sm:hidden">Privacy</span>
            </TabsTrigger>
            <TabsTrigger
              value="regulatory-disclosures"
              className="flex items-center space-x-2 data-[state=active]:bg-purple-600 data-[state=active]:text-white"
            >
              <FileText className="h-4 w-4" />
              <span className="hidden sm:inline">Regulatory</span>
              <span className="sm:hidden">Reg</span>
            </TabsTrigger>
            <TabsTrigger
              value="other"
              className="flex items-center space-x-2 data-[state=active]:bg-purple-600 data-[state=active]:text-white"
            >
              <Archive className="h-4 w-4" />
              <span>Other</span>
            </TabsTrigger>
          </TabsList>

          {/* Legal Notices Tab */}
          <TabsContent value="legal-notices" className="space-y-6">
            <Card className="bg-white border-gray-200">
              <CardHeader>
                <div className="flex items-center space-x-3">
                  <Scale className="h-6 w-6 text-purple-600" />
                  <div>
                    <CardTitle className="text-black">Legal Notices</CardTitle>
                    <CardDescription>Terms of service and legal agreements</CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <DocumentList
                  documents={[
                    { name: 'Legal Conditions & Disclosures', id: 'legal-conditions' },
                    { name: 'Terms of Use', id: 'terms-of-use' },
                    { name: 'Website Disclaimer', id: 'website-disclaimer' },
                    { name: 'Whistleblowing Policy', id: 'whistleblowing-policy' },
                  ]}
                />
              </CardContent>
            </Card>
          </TabsContent>

          {/* Privacy & Data Protection Tab */}
          <TabsContent value="privacy-data-protection" className="space-y-6">
            <Card className="bg-white border-gray-200">
              <CardHeader>
                <div className="flex items-center space-x-3">
                  <Shield className="h-6 w-6 text-purple-600" />
                  <div>
                    <CardTitle className="text-black">Privacy & Data Protection</CardTitle>
                    <CardDescription>
                      How we collect, use, and protect your personal information
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <DocumentList
                  documents={[
                    { name: 'Privacy Notice', id: 'privacy-notice' },
                    { name: 'POPIA and PAIA Manual', id: 'popia-paia-manual' },
                    { name: 'Data Protection Policy', id: 'data-protection-policy' },
                    { name: 'Cookie Policy', id: 'cookie-policy' },
                    { name: 'Data Processing Agreement', id: 'data-processing-agreement' },
                  ]}
                />

                <div className="bg-purple-50 p-4 rounded-lg mt-6">
                  <h4 className="text-black mb-2">Contact Our Data Protection Officer</h4>
                  <div className="space-y-2 text-sm text-gray-600">
                    <div className="flex items-center">
                      <Mail className="h-4 w-4 mr-2" />
                      <span>info@navigatewealth.co</span>
                    </div>
                    <div className="flex items-center">
                      <Phone className="h-4 w-4 mr-2" />
                      <span>+27 (0) 12 667 2505</span>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Regulatory Disclosures Tab */}
          <TabsContent value="regulatory-disclosures" className="space-y-6">
            <Card className="bg-white border-gray-200">
              <CardHeader>
                <div className="flex items-center space-x-3">
                  <FileText className="h-6 w-6 text-purple-600" />
                  <div>
                    <CardTitle className="text-black">Regulatory Disclosures</CardTitle>
                    <CardDescription>
                      Compliance information and regulatory requirements
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <DocumentList
                  documents={[
                    { name: 'Conflict of Interest', id: 'conflict-of-interest' },
                    { name: 'FAIS Disclosure', id: 'fais-disclosure' },
                    { name: 'FSP License Information', id: 'fsp-license' },
                    { name: 'Risk Disclosures', id: 'risk-disclosures' },
                    { name: 'Complaints Procedure', id: 'complaints-procedure' },
                    { name: 'Regulatory Compliance Report', id: 'compliance-report' },
                  ]}
                />

                <div className="bg-blue-50 p-4 rounded-lg mt-6">
                  <h4 className="text-black mb-2">Compliance Officer</h4>
                  <div className="space-y-2 text-sm text-gray-600">
                    <div className="flex items-center">
                      <Mail className="h-4 w-4 mr-2" />
                      <span>info@navigatewealth.co</span>
                    </div>
                    <div className="flex items-center">
                      <Phone className="h-4 w-4 mr-2" />
                      <span>+27 (0) 12 667 2505</span>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Other Tab */}
          <TabsContent value="other" className="space-y-6">
            <Card className="bg-white border-gray-200">
              <CardHeader>
                <div className="flex items-center space-x-3">
                  <Archive className="h-6 w-6 text-purple-600" />
                  <div>
                    <CardTitle className="text-black">Other Legal Information</CardTitle>
                    <CardDescription>Additional policies and legal notices</CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <DocumentList
                  documents={[
                    { name: 'PAIA Manual', id: 'paia-manual' },
                    { name: 'Disclaimers', id: 'disclaimers' },
                    { name: 'CIS Disclaimer', id: 'cis-disclaimer' },
                    { name: 'Third Party Services Policy', id: 'third-party-services' },
                    { name: 'Intellectual Property Notice', id: 'intellectual-property' },
                    { name: 'Anti-Money Laundering Policy', id: 'aml-policy' },
                  ]}
                />
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {/* Contact Information */}
        <Card className="mt-8 bg-white border-gray-200">
          <CardContent className="pt-6">
            <div className="text-center">
              <h3 className="text-black mb-4">Need Legal Assistance?</h3>
              <p className="text-gray-600 mb-6">
                If you have questions about any of our legal documents or need clarification on our
                policies, please don't hesitate to contact us.
              </p>
              <div className="flex flex-col sm:flex-row gap-4 justify-center items-center">
                <div className="flex items-center text-gray-600">
                  <Mail className="h-4 w-4 mr-2" />
                  <span>info@navigatewealth.co</span>
                </div>
                <div className="flex items-center text-gray-600">
                  <Phone className="h-4 w-4 mr-2" />
                  <span>+27 (0) 12 667 2505</span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default LegalPage;
