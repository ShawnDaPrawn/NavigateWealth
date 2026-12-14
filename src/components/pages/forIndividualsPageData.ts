/**
 * Static content of the For Individuals page (/solutions/individuals): the
 * services, the life milestones and the digital features. Pure data, read by
 * both designs (ForIndividualsPage and the Navigator redesign), so the copy
 * lives in one place whichever design is live.
 */
import {
  Heart,
  Shield,
  DollarSign,
  TrendingUp,
  Trophy,
  FileText,
  Briefcase,
  Home,
  Baby,
  GraduationCap,
  Smartphone,
  HeadphonesIcon,
  Monitor,
} from 'lucide-react';
import { COMPANY } from '@/config/companyFacts';

export const services = [
  {
    title: 'Medical Aid & Gap Cover',
    description:
      'Compare medical schemes and plan options across providers, and add gap cover for the specialist shortfalls your scheme does not pay.',
    icon: Heart,
    link: '/medical-aid',
    features: ['Medical scheme comparison', 'Gap cover options', 'Network plan options'],
    accent: 'from-rose-500 to-pink-600',
    accentLight: 'bg-rose-50 text-rose-600',
  },
  {
    title: 'Life, Disability & Severe Illness Cover',
    description:
      'Life, disability, severe illness and income protection cover that protects your income and the people who depend on you.',
    icon: Shield,
    link: '/risk-management',
    features: ['Income protection', 'Life cover', 'Severe illness cover'],
    accent: 'from-blue-500 to-indigo-600',
    accentLight: 'bg-blue-50 text-blue-600',
  },
  {
    title: 'Retirement Planning',
    description:
      'Plan the income you will need when you stop working, and save for it in the tax-efficient way the law allows.',
    icon: Trophy,
    link: '/retirement-planning',
    features: ['Retirement annuities', 'Preservation funds', 'Living annuities'],
    accent: 'from-amber-500 to-orange-600',
    accentLight: 'bg-amber-50 text-amber-600',
  },
  {
    title: 'Investments (Local & Offshore)',
    description:
      'Grow your wealth with local and offshore investments, and spread your currency risk beyond the rand.',
    icon: TrendingUp,
    link: '/investment-management',
    features: ['Local investments', 'Tax-free savings', 'Offshore diversification'],
    accent: 'from-emerald-500 to-teal-600',
    accentLight: 'bg-emerald-50 text-emerald-600',
  },
  {
    title: 'Estate Planning',
    description:
      'Wills, trusts and estate duty planning, so your estate passes to your heirs as you intend.',
    icon: FileText,
    link: '/estate-planning',
    features: ['Will drafting', 'Trust structures', 'Estate duty planning'],
    accent: 'from-violet-500 to-purple-600',
    accentLight: 'bg-violet-50 text-violet-600',
  },
  {
    title: 'Tax Planning',
    description: `Use the deductions, exemptions and tax-free savings the law allows, with tax returns and SARS compliance through our partner, ${COMPANY.taxPartner}.`,
    icon: DollarSign,
    link: '/tax-planning',
    features: ['Personal tax planning', 'Tax returns', 'SARS compliance'],
    accent: 'from-cyan-500 to-blue-600',
    accentLight: 'bg-cyan-50 text-cyan-600',
  },
];

export const lifeMilestones = [
  { icon: Briefcase, title: 'First Job', description: 'Starting your career' },
  { icon: Home, title: 'First Home', description: 'Purchasing property' },
  { icon: Heart, title: 'Marriage', description: 'Building together' },
  { icon: Baby, title: 'Children', description: 'Growing family' },
  { icon: GraduationCap, title: 'Retirement', description: 'Enjoying freedom' },
];

export const digitalFeatures = [
  {
    icon: Smartphone,
    title: 'Mobile Access',
    description: 'Use your client portal on your phone, tablet or computer',
  },
  {
    icon: Monitor,
    title: 'Client Portal',
    description: 'View all policies, statements and documents in one place',
  },
  {
    icon: FileText,
    title: 'Document Access',
    description: 'Download documents and sign them electronically',
  },
  {
    icon: HeadphonesIcon,
    title: 'Personal Support',
    description: 'Real human advice from a dedicated financial adviser',
  },
];
