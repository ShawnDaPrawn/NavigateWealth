/**
 * Static content of the For Businesses page (/solutions/businesses): the
 * service cards, the business stages, the trust strip and the digital
 * platform features. Pure data, read by both designs (ForBusinessesPage and
 * src/site/pages/NavigatorForBusinessesPage), so the copy lives in one place
 * whichever design is live.
 */
import {
  Building,
  Shield,
  Users,
  Calculator,
  Globe,
  TrendingUp,
  Trophy,
  FileText,
  Smartphone,
  HeadphonesIcon,
  Monitor,
  PieChart,
} from 'lucide-react';
import { COMPANY, TRUST_FACTS } from '@/config/companyFacts';

export const services = [
  {
    title: 'Employee Benefits',
    description:
      'Group retirement funds, group risk cover and medical aid for your staff, designed for your business and reviewed as it grows.',
    icon: Users,
    link: '/employee-benefits',
    features: ['Group retirement funds', 'Group risk cover', 'Group medical aid'],
    accent: 'from-blue-500 to-indigo-600',
    accentLight: 'bg-blue-50 text-blue-600',
  },
  {
    title: 'Risk Management',
    description:
      'Cover that keeps the business going when an owner or key person dies or is disabled.',
    icon: Shield,
    link: '/risk-management',
    features: ['Buy & sell cover', 'Key person cover', 'Contingent liability cover'],
    accent: 'from-rose-500 to-pink-600',
    accentLight: 'bg-rose-50 text-rose-600',
  },
  {
    title: 'Investment Solutions',
    description:
      'Investment of surplus business cash, from money market funds to longer-term portfolios.',
    icon: PieChart,
    link: '/investment-management',
    features: ['Surplus cash', 'Investment portfolios', 'Asset allocation'],
    accent: 'from-violet-500 to-purple-600',
    accentLight: 'bg-violet-50 text-violet-600',
  },
  {
    title: 'Tax Planning',
    description: `Business tax planning, with tax returns and SARS compliance through our partner, ${COMPANY.taxPartner}.`,
    icon: Calculator,
    link: '/tax-planning',
    features: ['Business tax planning', 'Tax returns', 'SARS compliance'],
    accent: 'from-amber-500 to-orange-600',
    accentLight: 'bg-amber-50 text-amber-600',
  },
];

export const businessStages = [
  { icon: Building, title: 'Startup', description: 'Launch phase' },
  { icon: TrendingUp, title: 'Growth', description: 'Scaling up' },
  { icon: Users, title: 'Expansion', description: 'Market presence' },
  { icon: Trophy, title: 'Maturity', description: 'Market leader' },
  { icon: Globe, title: 'Global', description: 'International' },
];

// Checkable facts only — see src/config/companyFacts.ts.
export const stats = TRUST_FACTS.slice(0, 3);

export const digitalFeatures = [
  {
    icon: Smartphone,
    title: 'Mobile Access',
    description: 'Use the client portal on your phone, tablet or computer',
  },
  {
    icon: Monitor,
    title: 'Client Portal',
    description: 'Policies, statements and documents in one place',
  },
  {
    icon: FileText,
    title: 'Regular Reviews',
    description: 'Scheduled reviews of your cover, benefits and investments',
  },
  {
    icon: HeadphonesIcon,
    title: 'Dedicated Support',
    description: 'One adviser who knows your business, for proactive guidance',
  },
];
