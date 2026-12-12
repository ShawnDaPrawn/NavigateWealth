/**
 * Static content of the marketing home page: SEO/structured data, the
 * services preview cards, the provider logo roster, and the hero slides.
 * Pure data — referenced by HomePage and its section components.
 */
import { createOrganizationSchema, createWebPageSchema, createFAQSchema } from '../seo/SEO';
import { getSEOData, commonFAQs } from '../seo/seo-config';
import { createWebSiteSchema } from '../seo/SEO';
import {
  allanGrayLogo,
  brightRockLogo,
  capitalLegacyLogo,
  discoveryLogo,
  hollardLogo,
  libertyLogo,
  momentumLogo,
  oldMutualLogo,
  sanlamLogo,
  stanlibLogo,
  sygniaLogo,
  justLogo,
} from '../shared/assets/provider-logos';
import {
  Shield,
  Target,
  TrendingUp,
  FileText,
  Calculator,
  Briefcase,
  Compass,
  Stethoscope,
} from 'lucide-react';
import { getOptimizedFallbackUrl } from '../../utils/optimizedImages';

// Card photographs, shared with the /services rows: one generated series in
// src/assets/service-cards/, served as optimised variants.
const riskCardImage = getOptimizedFallbackUrl('card-risk');
const medicalCardImage = getOptimizedFallbackUrl('card-medical');
const retirementCardImage = getOptimizedFallbackUrl('card-retirement');
const investmentCardImage = getOptimizedFallbackUrl('card-investment');
const estateCardImage = getOptimizedFallbackUrl('card-estate');
const taxCardImage = getOptimizedFallbackUrl('card-tax');
const employeeBenefitsCardImage = getOptimizedFallbackUrl('card-employee-benefits');
const financialCardImage = getOptimizedFallbackUrl('card-financial');

export const seoData = getSEOData('home');

// Combined structured data for homepage
export const homePageStructuredData = {
  '@context': 'https://schema.org',
  '@graph': [
    createOrganizationSchema(),
    createWebSiteSchema(),
    createWebPageSchema(seoData.title, seoData.description, seoData.canonicalUrl!),
    createFAQSchema(commonFAQs),
  ],
};

export const services = [
  {
    title: 'Risk Management',
    description:
      "Protect your family's financial future with comprehensive risk management solutions tailored to your needs.",
    icon: Shield,
    image: riskCardImage,
    imageKey: 'card-risk',
    link: '/risk-management',
  },
  {
    title: 'Retirement Planning',
    description:
      'Build wealth for retirement with strategies designed to maintain your lifestyle and financial independence.',
    icon: Target,
    image: retirementCardImage,
    imageKey: 'card-retirement',
    link: '/retirement-planning',
  },
  {
    title: 'Investment Management',
    description:
      'Grow your wealth with carefully selected local and offshore investments tailored to your risk profile.',
    icon: TrendingUp,
    image: investmentCardImage,
    imageKey: 'card-investment',
    link: '/investment-management',
  },
  {
    title: 'Estate Planning',
    description:
      'Preserve your legacy and minimize taxes with comprehensive wills, trusts, and tailored estate strategies.',
    icon: FileText,
    image: estateCardImage,
    imageKey: 'card-estate',
    link: '/estate-planning',
  },
  {
    title: 'Tax Planning',
    description:
      'Minimize tax liabilities and ensure compliance with expert strategies that optimize your tax position.',
    icon: Calculator,
    image: taxCardImage,
    imageKey: 'card-tax',
    link: '/tax-planning',
  },
  {
    title: 'Employee Benefits',
    description:
      'Attract and retain top talent with comprehensive employee benefit plans that enhance company culture.',
    icon: Briefcase,
    image: employeeBenefitsCardImage,
    imageKey: 'card-employee-benefits',
    link: '/employee-benefits',
  },
  {
    title: 'Financial Planning',
    description:
      'Holistic financial planning that aligns every part of your financial life with your personal goals.',
    icon: Compass,
    image: financialCardImage,
    imageKey: 'card-financial',
    link: '/financial-planning',
  },
  {
    title: 'Medical Aid',
    description:
      "Access quality healthcare with comprehensive medical aid schemes tailored to your family's needs.",
    icon: Stethoscope,
    image: medicalCardImage,
    imageKey: 'card-medical',
    link: '/medical-aid',
  },
];

/** The three reasons on the home page's "Why us?" panel, in both designs. */
export const whyUs = [
  {
    title: "We're Independent",
    description: 'Unbiased advice and access to top-tier products from multiple providers.',
  },
  {
    title: "We're Customer-Centric",
    description: "We tailor all planning around each client's goals, values, and timeline.",
  },
  {
    title: "We're Technology-Enabled",
    description: 'We integrate tech to streamline onboarding, analysis, and portfolio monitoring.',
  },
] as const;

/**
 * The home page enquiry form's "Service of interest" choices, in both designs.
 * `value` is what the enquiry records, so it stays exactly as leads have
 * always arrived.
 */
export const ENQUIRY_DEFAULT_SERVICE = 'General consultation / All Service';
export const enquiryServiceOptions = [
  { value: ENQUIRY_DEFAULT_SERVICE, label: 'General consultation' },
  { value: 'Risk Management', label: 'Risk Management' },
  { value: 'Medical Aid', label: 'Medical Aid' },
  { value: 'Investment Management', label: 'Investment Management' },
  { value: 'Retirement Planning', label: 'Retirement Planning' },
  { value: 'Group Benefits', label: 'Group Benefits' },
  { value: 'Tax Planning', label: 'Tax Planning' },
  { value: 'Estate Planning', label: 'Estate Planning' },
] as const;

export const providers = [
  { name: 'Discovery', logo: discoveryLogo },
  { name: 'Old Mutual', logo: oldMutualLogo },
  { name: 'Sanlam', logo: sanlamLogo },
  { name: 'Liberty', logo: libertyLogo },
  { name: 'Momentum', logo: momentumLogo },
  { name: 'Allan Gray', logo: allanGrayLogo },
  { name: 'BrightRock', logo: brightRockLogo },
  { name: 'Hollard', logo: hollardLogo },
  { name: 'Stanlib', logo: stanlibLogo },
  { name: 'Capital Legacy', logo: capitalLegacyLogo },
  { name: 'Sygnia', logo: sygniaLogo },
  { name: 'JUST', logo: justLogo },
];

export const heroSlides = [
  {
    id: 1,
    title: 'Secure Your Financial',
    titleAccent: ' Future.',
    description:
      'Create a financial future that matches your ambition with personal, comprehensive solutions designed with you in mind.',
    primaryAction: {
      text: 'Get Started',
      link: '/signup',
    },
    secondaryAction: {
      text: 'Our Services',
      link: '/services',
    },
  },
  {
    id: 2,
    title: 'Secure Your Retirement With',
    titleAccent: ' Confidence.',
    description:
      'Build wealth systematically with retirement strategies designed to maintain your lifestyle and financial independence for years to come.',
    primaryAction: {
      text: 'Plan My Retirement',
      link: '/retirement-planning',
    },
    secondaryAction: {
      text: 'Get Quote',
      link: '/get-quote',
    },
  },
  {
    id: 3,
    title: 'Grow Your Wealth With',
    titleAccent: ' Expert Guidance.',
    description:
      'Maximize returns with carefully selected local and offshore investments, tailored to your risk profile and financial goals.',
    primaryAction: {
      text: 'Explore Investments',
      link: '/investment-management',
    },
    secondaryAction: {
      text: 'Contact Adviser',
      link: '/contact',
    },
  },
  {
    id: 4,
    title: 'Protect What Matters',
    titleAccent: ' Most.',
    description:
      "Safeguard your family's financial future with comprehensive risk management solutions tailored to your unique needs and circumstances.",
    primaryAction: {
      text: 'Protect My Family',
      link: '/risk-management',
    },
    secondaryAction: {
      text: 'Learn More',
      link: '/services',
    },
  },
];
