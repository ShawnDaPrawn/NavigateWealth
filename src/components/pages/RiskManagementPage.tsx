/**
 * RiskManagementPage — Refactored to use ServicePageTemplate.
 *
 * Originally the canonical hand-built template (v3) that all other service
 * pages were modelled on. Now uses the same ServicePageTemplate they do,
 * ensuring a single source of truth for layout, modals, and section order.
 */

import React from 'react';
import { useImagePreload } from '../../hooks/useImagePreload';
import { getSEOData, riskManagementFAQs } from '../seo/seo-config';
import { ServicePageTemplate, type CoverContent } from '../templates/ServicePageTemplate';
import {
  Shield,
  Heart,
  UserCheck,
  Activity,
  Banknote,
  Briefcase,
  Building,
  Crown,
  Users,
  Search,
  MessageSquare,
  CheckCircle2,
} from 'lucide-react';
import {
  discoveryLogo,
  libertyLogo,
  hollardLogo,
  brightRockLogo,
  oldMutualLogo,
  sanlamLogo,
  momentumLogo,
} from '../shared/assets/provider-logos';
import { getOptimizedFallbackUrl } from '../../utils/optimizedImages';

// Photographs: one generated series for the eight service pages, served as the
// optimised variants in public/img/optimized (sources in src/assets/service-pages).
const riskHeroImage = getOptimizedFallbackUrl('service-risk-hero');
const lifeCoverImage = getOptimizedFallbackUrl('service-risk-life-cover');
const disabilityCoverImage = getOptimizedFallbackUrl('service-risk-disability');
const severeIllnessCoverImage = getOptimizedFallbackUrl('service-risk-severe-illness');
const incomeProtectionImage = getOptimizedFallbackUrl('service-risk-income-protection');
const otherBenefitsImage = getOptimizedFallbackUrl('service-risk-other-benefits');
const buySellImage = getOptimizedFallbackUrl('service-risk-buy-sell');
const keyPersonImage = getOptimizedFallbackUrl('service-risk-key-person');
const contingentLiabilityImage = getOptimizedFallbackUrl('service-risk-contingent-liability');

// ── Partner logos for marquee ─────────────────────────────────────────────────

const partnerLogos = [
  { id: 'discovery', name: 'Discovery', logo: discoveryLogo, est: '1992' },
  { id: 'sanlam', name: 'Sanlam', logo: sanlamLogo, est: '1918' },
  { id: 'momentum', name: 'Momentum', logo: momentumLogo, est: '1966' },
  { id: 'liberty', name: 'Liberty', logo: libertyLogo, est: '1957' },
  { id: 'old-mutual', name: 'Old Mutual', logo: oldMutualLogo, est: '1845' },
  { id: 'brightrock', name: 'BrightRock', logo: brightRockLogo, est: '2011' },
  { id: 'hollard', name: 'Hollard', logo: hollardLogo, est: '1980' },
];

// ── Tab icons ─────────────────────────────────────────────────────────────────

const INDIVIDUAL_TAB_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  'life-cover': Heart,
  disability: UserCheck,
  'severe-illness': Activity,
  'income-protection': Banknote,
  'other-benefits': Crown,
};

const BUSINESS_TAB_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  'buy-sell': Building,
  'key-person': Users,
  'contingent-liability': Briefcase,
};

// ── Individual cover data ─────────────────────────────────────────────────────

const individualToggleOptions = [
  { id: 'life-cover', label: 'Life Cover' },
  { id: 'disability', label: 'Disability' },
  { id: 'severe-illness', label: 'Severe Illness' },
  { id: 'income-protection', label: 'Income Protection' },
  { id: 'other-benefits', label: 'Other Benefits' },
];

const individualProducts: Record<string, CoverContent> = {
  'life-cover': {
    title: 'Life Cover',
    description: "Comprehensive life insurance to protect your family's financial future.",
    benefitsDescription:
      "Life cover provides essential financial security for your family by ensuring they can maintain their standard of living, pay off outstanding debts, and secure their future even when you're no longer there to provide for them.",
    features: [
      { title: 'Death Benefit', description: 'Lump-sum payout to beneficiaries' },
      {
        title: 'Terminal Illness',
        description: 'Advanced payment if diagnosed with terminal illness',
      },
      { title: 'Accidental Death', description: 'Additional cover for accidental death' },
      { title: 'Family Income Benefit', description: 'Regular monthly payments to your family' },
    ],
    benefits: [
      'Payout free of income tax for beneficiaries',
      'Cover amount set by your needs analysis',
      'Level or age-rated premium patterns',
      'Option to increase cover at life events',
    ],
    image: lifeCoverImage,
    imageKey: 'service-risk-life-cover',
  },
  disability: {
    title: 'Disability Cover',
    description: 'Lump-sum payout if you become permanently disabled and unable to work.',
    benefitsDescription:
      'Capital Disability cover provides a comprehensive lump-sum payout when permanent disability prevents you from working. This single payment gives you immediate access to significant funds to restructure your life, pay off debts, and adapt your living environment.',
    features: [
      { title: 'Capital Disability', description: 'Lump-sum payment for permanent disability' },
      { title: 'Occupational Disability', description: 'Cover specific to your occupation' },
      { title: 'Functional Disability', description: 'Based on loss of specific functions' },
      {
        title: 'Severe Disability',
        description: 'Enhanced payout for total and permanent disability',
      },
    ],
    benefits: [
      'Lump sum sized to your income and capital needs',
      'Immediate access to substantial capital',
      'Payout free of income tax',
      'Worldwide coverage available',
    ],
    image: disabilityCoverImage,
    imageKey: 'service-risk-disability',
  },
  'severe-illness': {
    title: 'Severe Illness Cover',
    description: "Financial support when you're diagnosed with a critical illness.",
    benefitsDescription:
      "Severe illness cover pays a lump sum when you're diagnosed with a covered condition, so you can focus on your recovery. The payout is yours to use as you choose: treatment your medical aid does not cover, time off work, or changes at home.",
    features: [
      { title: 'Covered Conditions', description: 'A wide range of defined critical conditions' },
      { title: 'Early Stage Cover', description: 'Partial payments for early-stage conditions' },
      {
        title: 'Severity-Based Payouts',
        description: 'Payout tiered by how severe the condition is',
      },
      {
        title: 'Flexible Use',
        description: 'Spend the payout on treatment, recovery or living costs',
      },
    ],
    benefits: [
      'Tax-free lump sum payment',
      'No restrictions on how funds are used',
      'Covers cancer, heart attack, stroke and more',
      'Option for buy-back cover after a claim',
    ],
    image: severeIllnessCoverImage,
    imageKey: 'service-risk-severe-illness',
  },
  'income-protection': {
    title: 'Income Protection',
    description: "Monthly income replacement if you can't work due to illness or injury.",
    benefitsDescription:
      'Income protection acts as a financial safety net, providing regular monthly payments when illness or injury prevents you from working. Premiums are not tax-deductible, so the benefit is paid tax-free, and insurers cover up to 100% of your net (after-tax) income, subject to their own limits.',
    features: [
      { title: 'Monthly Benefit', description: 'Regular income replacement payments' },
      {
        title: 'Waiting Period',
        description: 'From 7 days to 24 months, depending on the insurer',
      },
      { title: 'Benefit Period', description: 'Payments until retirement age if needed' },
      { title: 'Partial Disability', description: 'Proportional benefits for reduced capacity' },
    ],
    benefits: [
      'Up to 100% of net (after-tax) monthly income',
      'Benefit payments are tax-free',
      'Inflation-linked increases available',
      'Covers illness and accidental injury',
      'Rehabilitation and return-to-work support',
    ],
    image: incomeProtectionImage,
    imageKey: 'service-risk-income-protection',
  },
  'other-benefits': {
    title: 'Other Benefits',
    description: 'Additional protection options to complement your core cover.',
    benefitsDescription:
      'Additional benefits provide comprehensive protection beyond basic coverage, ensuring you and your family are protected against a wide range of unexpected events. These supplementary benefits offer immediate financial assistance for specific situations.',
    features: [
      { title: 'Future Insurability', description: 'Increase cover without medical underwriting' },
      { title: 'Premium Waiver', description: "Premiums waived if you can't work" },
      { title: 'Funeral Cover', description: 'Immediate funds for funeral expenses' },
      { title: 'Education Protection', description: "Funds to continue children's education" },
    ],
    benefits: [
      'Guaranteed insurability at life events',
      'No medical questions for increases',
      'Immediate access to funeral funds',
      'Peace of mind for education costs',
    ],
    image: otherBenefitsImage,
    imageKey: 'service-risk-other-benefits',
  },
};

const individualImageAltMap: Record<string, string> = {
  'life-cover': 'Parents making breakfast in the kitchen with their young son',
  disability: 'Professional who uses a wheelchair working at his desk with a colleague',
  'severe-illness': 'Woman and her husband in a calm consultation with her doctor',
  'income-protection': 'Self-employed electrician loading his tools into his bakkie in the morning',
  'other-benefits': 'Mother reading a story to her two children',
};

// ── Business cover data ───────────────────────────────────────────────────────

const businessToggleOptions = [
  { id: 'buy-sell', label: 'Buy & Sell' },
  { id: 'key-person', label: 'Key Person' },
  { id: 'contingent-liability', label: 'Contingent Liability' },
];

const businessProducts: Record<string, CoverContent> = {
  'buy-sell': {
    title: 'Buy & Sell Agreements',
    description:
      'Ensures smooth transfer of ownership on death or disability of a business partner.',
    benefitsDescription:
      "Buy & Sell agreements provide essential business continuity protection by ensuring that surviving partners can acquire the deceased partner's share without financial strain. This coverage eliminates potential disputes and protects the business from external parties gaining unwanted control.",
    features: [
      {
        title: 'Ownership Transfer',
        description: 'Funded transfer of shares on death or disability',
      },
      { title: 'Valuation Agreement', description: 'Pre-agreed business valuation method' },
      { title: 'Trigger Events', description: 'Cover for death, disability and critical illness' },
      {
        title: 'Estate Duty',
        description: 'Structured to qualify for the buy-and-sell exemption',
      },
    ],
    benefits: [
      'Pre-agreed valuation and transfer process',
      'Prevents external parties gaining control',
      'Immediate funds for share purchase',
      "Protects surviving partners' interests",
      'Maintains business continuity',
    ],
    image: buySellImage,
    imageKey: 'service-risk-buy-sell',
  },
  'key-person': {
    title: 'Key Person Insurance',
    description:
      'Covers financial loss from death or disability of a key employee or business owner.',
    benefitsDescription:
      'Key Person insurance recognises that certain individuals are critical to your business success. When these key people are unable to work, this coverage compensates your business for lost revenue, recruitment costs, and training expenses, maintaining operational stability.',
    features: [
      { title: 'Revenue Protection', description: 'Compensates for lost profits and income' },
      { title: 'Recruitment Costs', description: 'Funds to hire and train a replacement' },
      { title: 'Loan Security', description: 'Protects against business loan defaults' },
      { title: 'Business Continuity', description: 'Maintains operations during transition' },
    ],
    benefits: [
      'Compensation for lost revenue and profits',
      'Funds for recruitment and training costs',
      'Protection against business loan defaults',
      'Maintains stakeholder confidence',
      'Covers operational disruptions',
    ],
    image: keyPersonImage,
    imageKey: 'service-risk-key-person',
  },
  'contingent-liability': {
    title: 'Contingent Liability Cover',
    description: 'Settles business debts and obligations if an owner or guarantor passes away.',
    benefitsDescription:
      'Contingent Liability cover protects your business and remaining owners from inherited financial obligations when a business owner or guarantor dies, ensuring that business debts and loans are settled without threatening operations.',
    features: [
      { title: 'Debt Settlement', description: 'Funds to repay guaranteed debts' },
      { title: 'Personal Guarantees', description: 'Covers personally signed loan guarantees' },
      { title: 'Business Loans', description: 'Protects against bank and creditor claims' },
      { title: 'Asset Protection', description: 'Prevents forced liquidation of assets' },
    ],
    benefits: [
      'Funds to settle guaranteed debts',
      'Protects surviving owners from liability',
      'Maintains business credit rating',
      'Prevents forced asset liquidation',
      'Ensures business stability',
    ],
    image: contingentLiabilityImage,
    imageKey: 'service-risk-contingent-liability',
  },
};

const businessImageAltMap: Record<string, string> = {
  'buy-sell': 'Three co-founders of a small engineering firm working around a drawing table',
  'key-person': 'Senior specialist guiding a younger colleague on the factory floor',
  'contingent-liability': "Business owner reviewing loan documents with his wife's support",
};

// ── Main page ─────────────────────────────────────────────────────────────────

export function RiskManagementPage() {
  const seoData = getSEOData('risk-management');

  useImagePreload([
    riskHeroImage,
    lifeCoverImage,
    disabilityCoverImage,
    severeIllnessCoverImage,
    incomeProtectionImage,
    otherBenefitsImage,
    buySellImage,
    keyPersonImage,
    contingentLiabilityImage,
  ]);

  return (
    <ServicePageTemplate
      seoData={seoData}
      config={{
        seoKey: 'risk-management',

        hero: {
          badgeText: 'Risk Management Solutions',
          titleLine1: 'Protecting What',
          titleLine2: 'Matters Most',
          searchHeading: { lead: 'Life Cover and Risk Management', accent: 'in South Africa' },
          description:
            'Comprehensive risk cover for individuals and businesses. We compare cover across the insurers we work with to find protection that fits your needs and budget — tailored to your life.',
          heroImage: riskHeroImage,
          heroImageKey: 'service-risk-hero',
          heroImageAlt: 'Young family having a picnic on a hillside at golden hour',
          statusLabel: 'Cover Status',
          statusValue: 'Individuals & Businesses',
          stats: [
            { value: String(partnerLogos.length), label: 'Insurers Compared' },
            { value: '5', label: 'Cover Types' },
            { value: '3', label: 'Business Solutions' },
          ],
          quoteLink: '/get-quote/risk-management/contact',
          heroStyle: 'unified',
        },

        individuals: {
          badgeText: 'For Individuals',
          title: 'Risk Cover for Individuals',
          subtitle: 'Tailored protection for you and your family — across every stage of life.',
          tabIcons: INDIVIDUAL_TAB_ICONS,
          toggleOptions: individualToggleOptions,
          products: individualProducts,
          imageAltMap: individualImageAltMap,
          cardIcon: Shield,
          cardLabel: 'Personal Cover',
          quoteLink: '/get-quote/risk-management/contact',
          ariaLabel: 'Risk cover for individuals',
        },

        business: {
          badgeText: 'For Businesses',
          title: 'Risk Cover for Businesses',
          subtitle:
            'Safeguarding business continuity, key personnel, and financial obligations — so nothing derails your business.',
          tabIcons: BUSINESS_TAB_ICONS,
          toggleOptions: businessToggleOptions,
          products: businessProducts,
          imageAltMap: businessImageAltMap,
          cardIcon: Briefcase,
          cardLabel: 'Business Cover',
          quoteLink: '/get-quote/risk-management/contact',
          ariaLabel: 'Risk cover for businesses',
        },

        partners: {
          logos: partnerLogos,
        },

        form: {
          specialistType: 'risk management',
          selectLabel: 'Cover Required',
          selectPlaceholder: 'Select your need',
          selectOptions: [
            { value: 'life-cover', label: 'Life Cover' },
            { value: 'disability-cover', label: 'Disability Cover' },
            { value: 'severe-illness', label: 'Severe Illness Cover' },
            { value: 'income-protection', label: 'Income Protection' },
            { value: 'business-cover', label: 'Business Cover' },
            { value: 'comprehensive', label: 'Comprehensive Cover' },
          ],
          textareaPlaceholder:
            'Tell us about your risk management requirements and family situation...',
          selectFieldName: 'coverRequired',
        },

        structuredDataOffers: [
          {
            name: 'Life Cover',
            description: 'Lump-sum payout to beneficiaries on death or terminal illness diagnosis.',
          },
          {
            name: 'Disability Cover',
            description: 'Once-off capital lump sum if permanently disabled and unable to work.',
          },
          {
            name: 'Severe Illness Cover',
            description: 'Tax-free lump sum on diagnosis of a covered critical illness.',
          },
          {
            name: 'Income Protection',
            description:
              'Monthly income replacement of up to 100% of net (after-tax) income if unable to work.',
          },
          {
            name: 'Buy & Sell Agreements',
            description:
              'Business continuity cover funding ownership transfer on death or disability.',
          },
          {
            name: 'Key Person Insurance',
            description:
              'Protects the business against financial loss from the death or disability of a key employee.',
          },
          {
            name: 'Contingent Liability Cover',
            description: 'Settles guaranteed business debts if an owner or guarantor dies.',
          },
        ],
        structuredDataServiceType: 'Insurance Advisory',
        structuredDataServiceName: 'Risk Management Insurance',
        breadcrumbs: [
          { name: 'Home', url: 'https://www.navigatewealth.co' },
          { name: 'Services', url: 'https://www.navigatewealth.co/services' },
          { name: 'Risk Management' },
        ],
        preloadImages: [],
        faqs: riskManagementFAQs,

        approach: {
          serviceName: 'How We Protect You',
          headerDescription:
            'At Navigate Wealth, we follow a clear 3-step methodology to ensure you receive the most appropriate risk management solution that aligns with your needs and budget.',
          steps: [
            {
              step: '1',
              title: 'Ascertain Needs',
              icon: Search,
              description:
                'Comprehensive assessment of your unique risk profile, financial situation, and protection requirements.',
              details: [
                'Comprehensive financial analysis',
                'Risk tolerance evaluation',
                'Life stage assessment',
                'Dependency analysis',
                'Current coverage review',
              ],
              color: 'from-blue-500 to-indigo-600',
            },
            {
              step: '2',
              title: 'Provide Advice and Solutions',
              icon: MessageSquare,
              description:
                'Tailored risk management solutions with multiple provider options, designed around your specific needs.',
              details: [
                'Customized solution design',
                'Provider comparison analysis',
                'Cost-benefit evaluation',
                'Product feature matching',
                'Implementation roadmap',
              ],
              color: 'from-green-500 to-emerald-600',
            },
            {
              step: '3',
              title: 'Implement Recommendation',
              icon: CheckCircle2,
              description:
                'Full explanation, terms review, and ongoing support commitment before any implementation.',
              details: [
                'Detailed explanation of benefits',
                'Terms and conditions review',
                'Premium structure clarification',
                'Claims process walkthrough',
                'Ongoing support commitment',
              ],
              color: 'from-purple-500 to-violet-600',
            },
          ],
          summaryCards: [],
          commitmentText:
            'We only proceed when you fully understand your chosen solution and are completely satisfied with your decision. Your peace of mind is our priority.',
        },
      }}
    />
  );
}
