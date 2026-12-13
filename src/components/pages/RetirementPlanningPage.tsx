/**
 * RetirementPlanningPage — Aligned to RiskManagementPage v3 template
 * via ServicePageTemplate.
 */

import React from 'react';
import { useImagePreload } from '../../hooks/useImagePreload';
import { getSEOData, retirementPlanningFAQs } from '../seo/seo-config';
import { ServicePageTemplate, type CoverContent } from '../templates/ServicePageTemplate';
import {
  PiggyBank,
  Target,
  TrendingUp,
  Calendar,
  DollarSign,
  Building,
  Shield,
  Briefcase,
  Users,
  Search,
  MessageSquare,
  CheckCircle2,
} from 'lucide-react';
import {
  allanGrayLogo,
  sygniaLogo,
  discoveryLogo,
  libertyLogo,
  stanlibLogo,
  inn8Logo,
  oldMutualLogo,
  sanlamLogo,
  momentumLogo,
  justLogo,
  brightRockLogo,
  hollardLogo,
  capitalLegacyLogo,
} from '../shared/assets/provider-logos';
import { getOptimizedFallbackUrl } from '../../utils/optimizedImages';
import { SERVICE_FIGURES as F } from './servicePageFigures';

// Photographs: one generated series for the eight service pages, served as the
// optimised variants in public/img/optimized (sources in src/assets/service-pages).
const retirementHeroImage = getOptimizedFallbackUrl('service-retirement-hero');
const retirementAnnuityImage = getOptimizedFallbackUrl('service-retirement-annuities');
const preservationImage = getOptimizedFallbackUrl('service-retirement-preservation');
const livingAnnuityImage = getOptimizedFallbackUrl('service-retirement-living-annuities');
const fixedAnnuityImage = getOptimizedFallbackUrl('service-retirement-fixed-annuity');
const blendedAnnuityImage = getOptimizedFallbackUrl('service-retirement-blended-annuity');
const pensionFundImage = getOptimizedFallbackUrl('service-retirement-pension-funds');
const providentFundImage = getOptimizedFallbackUrl('service-retirement-provident-funds');
const groupRaImage = getOptimizedFallbackUrl('service-retirement-group-ras');
const annuityProductsImage = getOptimizedFallbackUrl('service-retirement-annuity-products');

const partnerLogos = [
  { id: 'allan-gray', name: 'Allan Gray', logo: allanGrayLogo, est: '1973' },
  { id: 'sygnia', name: 'Sygnia', logo: sygniaLogo, est: '2003' },
  { id: 'brightrock', name: 'BrightRock', logo: brightRockLogo, est: '2011' },
  { id: 'hollard', name: 'Hollard', logo: hollardLogo, est: '1980' },
  { id: 'capital-legacy', name: 'Capital Legacy', logo: capitalLegacyLogo, est: '2005' },
  { id: 'discovery', name: 'Discovery', logo: discoveryLogo, est: '1992' },
  { id: 'liberty', name: 'Liberty', logo: libertyLogo, est: '1957' },
  { id: 'stanlib', name: 'Stanlib', logo: stanlibLogo, est: '2002' },
  { id: 'inn8', name: 'INN8', logo: inn8Logo, est: '2018' },
  { id: 'old-mutual', name: 'Old Mutual', logo: oldMutualLogo, est: '1845' },
  { id: 'sanlam', name: 'Sanlam', logo: sanlamLogo, est: '1918' },
  { id: 'momentum', name: 'Momentum', logo: momentumLogo, est: '1966' },
  { id: 'just', name: 'JUST', logo: justLogo, est: '2014' },
];

const INDIVIDUAL_TAB_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  'retirement-annuities': PiggyBank,
  preservation: Shield,
  'living-annuities': TrendingUp,
  'fixed-annuity': Calendar,
  'blended-annuity': Target,
};

const individualToggleOptions = [
  { id: 'retirement-annuities', label: 'Retirement Annuities' },
  { id: 'preservation', label: 'Preservation Funds' },
  { id: 'living-annuities', label: 'Living Annuities' },
  { id: 'fixed-annuity', label: 'Fixed / Life Annuity' },
  { id: 'blended-annuity', label: 'Blended Annuity' },
];

const individualProducts: Record<string, CoverContent> = {
  'retirement-annuities': {
    title: 'Retirement Annuities',
    description: 'Tax-efficient long-term retirement savings with maximum annual deductions.',
    benefitsDescription:
      'Retirement annuities provide the cornerstone of retirement planning with generous tax deductions and long-term growth potential. These tax-advantaged vehicles allow you to save systematically for retirement while reducing your annual tax liability. Under the two-pot system, one-third of each contribution goes to a savings component you can draw on once a tax year, and two-thirds is preserved for retirement.',
    features: [
      {
        title: 'Tax Deductions',
        description: `${F.retirementDeductionRate} of income, up to ${F.retirementDeductionCap} a year`,
      },
      {
        title: 'Tax-Free Growth',
        description: 'No tax on interest, dividends or gains in the fund',
      },
      { title: 'Flexible Contributions', description: 'Choose your monthly or lump-sum amounts' },
      {
        title: 'Professional Management',
        description: 'Expert fund managers optimise your portfolio',
      },
    ],
    benefits: [
      `Annual tax deduction up to ${F.retirementDeductionCap}`,
      'Tax-free growth until retirement',
      'Flexible contribution options',
      'Professional investment management',
      'Savings pot access once a tax year (two-pot system)',
    ],
    image: retirementAnnuityImage,
    imageKey: 'service-retirement-annuities',
  },
  preservation: {
    title: 'Preservation Funds',
    description: 'Preserve and grow your retirement benefits when you leave an employer.',
    benefitsDescription:
      'Preservation funds protect your accumulated retirement benefits when leaving employment, so your retirement savings stay invested and tax-sheltered. Under the two-pot system your savings component can be drawn on once a tax year and your retirement component stays invested until you retire. The one full or partial withdrawal before retirement applies only to savings built up before 1 September 2024.',
    features: [
      { title: 'Benefit Preservation', description: 'Protect accumulated retirement savings' },
      { title: 'Tax-Free Growth', description: 'Continue tax-efficient compounding' },
      {
        title: 'Two-Pot Access',
        description: 'Savings pot once a tax year; one vested withdrawal',
      },
      { title: 'Annuity Conversion', description: 'Convert to living annuity at retirement' },
    ],
    benefits: [
      'Preserve existing retirement benefits',
      'Continue tax-efficient growth',
      'No tax on transfer from your employer fund',
      'Professional fund management',
      'Option to convert to living annuity',
    ],
    image: preservationImage,
    imageKey: 'service-retirement-preservation',
  },
  'living-annuities': {
    title: 'Living Annuities',
    description: 'Flexible retirement income with investment choice and control.',
    benefitsDescription:
      'Living annuities provide flexible retirement income solutions that allow you to remain invested while drawing a regular income. You keep control over investment decisions and choose your drawdown rate once a year. Your capital stays invested, so the income is not guaranteed: it depends on your drawdown rate and on investment returns.',
    features: [
      {
        title: 'Flexible Drawdowns',
        description: `Choose between ${F.livingAnnuityMinDrawdown} and ${F.livingAnnuityMaxDrawdown} per year`,
      },
      { title: 'Investment Control', description: 'Select your own investment portfolio' },
      { title: 'Capital Growth', description: 'Remaining capital stays invested' },
      { title: 'Inheritance', description: 'Remaining capital passes to your beneficiaries' },
    ],
    benefits: [
      `Flexible withdrawal rates (${F.livingAnnuityMinDrawdown} - ${F.livingAnnuityMaxDrawdown})`,
      'Investment choice and control',
      'Capital growth potential',
      'Remaining capital passes to beneficiaries',
      'Drawdown rate reviewed once a year',
    ],
    image: livingAnnuityImage,
    imageKey: 'service-retirement-living-annuities',
  },
  'fixed-annuity': {
    title: 'Fixed / Life Annuity',
    description: 'Guaranteed retirement income for life, at a level or increasing rate.',
    benefitsDescription:
      'Fixed or Life Annuities provide guaranteed income for life, offering peace of mind with predictable monthly payments. These annuities protect against longevity risk, so you cannot outlive your income. You choose at the outset whether the income stays level or increases each year, for example in line with inflation, and the choice cannot be changed afterwards.',
    features: [
      { title: 'Guaranteed Income', description: 'Monthly income paid for life' },
      { title: 'Longevity Protection', description: 'Income that cannot run out' },
      { title: 'Inflation Options', description: 'Choose inflation-linked increases' },
      { title: 'No Investment Risk', description: 'Income unaffected by market movements' },
    ],
    benefits: [
      'Guaranteed income for life',
      'Protection against longevity risk',
      'Level or annually increasing income',
      'Optional inflation-linked increases',
      'No investment risk exposure',
    ],
    image: fixedAnnuityImage,
    imageKey: 'service-retirement-fixed-annuity',
  },
  'blended-annuity': {
    title: 'Blended Annuity',
    description: 'Optimal combination of guaranteed income and investment growth potential.',
    benefitsDescription:
      'Blended Annuities offer the best of both worlds by combining the security of a Life Annuity with the flexibility and growth potential of a Living Annuity. This hybrid approach provides partial guaranteed income for essential expenses while allowing remaining capital to grow and provide flexible withdrawals, balancing security with opportunity.',
    features: [
      { title: 'Hybrid Structure', description: 'Combines guaranteed and flexible income' },
      { title: 'Essential Cover', description: 'Guaranteed portion covers core expenses' },
      { title: 'Growth Potential', description: 'Flexible portion remains invested' },
      { title: 'Custom Allocation', description: 'Choose your guaranteed vs flexible split' },
    ],
    benefits: [
      'Mix of guaranteed and flexible income',
      'Partial longevity risk protection',
      'Investment growth opportunities',
      'Customizable allocation percentages',
      'Balance between security and flexibility',
    ],
    image: blendedAnnuityImage,
    imageKey: 'service-retirement-blended-annuity',
  },
};

const BUSINESS_TAB_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  'pension-funds': Building,
  'provident-funds': DollarSign,
  'group-ras': Users,
  'annuity-products': Calendar,
};

const businessToggleOptions = [
  { id: 'pension-funds', label: 'Pension Funds' },
  { id: 'provident-funds', label: 'Provident Funds' },
  { id: 'group-ras', label: 'Group RAs' },
  { id: 'annuity-products', label: 'Annuity Products' },
];

const businessProducts: Record<string, CoverContent> = {
  'pension-funds': {
    title: 'Pension Funds',
    description:
      'Traditional employer-sponsored retirement benefits with defined contributions and tax advantages.',
    benefitsDescription:
      'Pension funds provide structured retirement benefits for employees through employer and employee contributions. These funds offer tax-deductible contributions and professional fund management. Under the two-pot system, two-thirds of each contribution is preserved until retirement, while one-third goes to a savings component members can draw on once a tax year.',
    features: [
      { title: 'Tax-Deductible', description: 'Employer contributions are tax-deductible' },
      {
        title: 'Preservation Rules',
        description: 'Two-thirds of contributions kept for retirement',
      },
      { title: 'Trustee Governance', description: 'Professional trustee oversight' },
      { title: 'Retention Tool', description: 'Valuable employee retention benefit' },
    ],
    benefits: [
      'Tax-deductible employer contributions',
      'Two-thirds of contributions kept for retirement',
      'Professional trustee governance',
      'Default investment portfolios for members',
      'Employee retention benefits',
    ],
    image: pensionFundImage,
    imageKey: 'service-retirement-pension-funds',
  },
  'provident-funds': {
    title: 'Provident Funds',
    description:
      'Employer-sponsored retirement savings, now under the same rules as pension funds for new contributions.',
    benefitsDescription:
      'Provident funds once allowed members to take their whole benefit in cash at retirement. Since 1 March 2021, new contributions follow the same rules as pension funds: up to one-third may be taken as a lump sum and the rest buys an income. Savings built up before that date, with their growth, can still be taken in cash, as can the benefits of members who were 55 or older on that date and stayed in the same fund. The two-pot system applies to contributions from 1 September 2024.',
    features: [
      { title: 'Vested Rights', description: 'Pre-March 2021 savings can still be taken in cash' },
      { title: 'Aligned Rules', description: 'New contributions follow pension fund rules' },
      { title: 'Tax Benefits', description: 'Same tax deduction as a pension fund' },
      { title: 'Two-Pot Access', description: 'Savings pot withdrawal once a tax year' },
    ],
    benefits: [
      'Cash access to pre-March 2021 savings at retirement',
      'Same tax deduction as a pension fund',
      'Savings pot access once a tax year',
      'Two-thirds of contributions kept for retirement',
    ],
    image: providentFundImage,
    imageKey: 'service-retirement-provident-funds',
  },
  'group-ras': {
    title: 'Group Retirement Annuities (RAs)',
    description:
      'Employer-facilitated retirement savings with individual ownership and maximum flexibility.',
    benefitsDescription:
      'Group Retirement Annuities combine the convenience of employer-facilitated contributions with individual policy ownership. These arrangements offer employees maximum flexibility and portability, as they own their policies individually while benefiting from group discounts and simplified payroll deductions arranged by their employer.',
    features: [
      { title: 'Individual Ownership', description: 'Employees own their own policies' },
      { title: 'Full Portability', description: 'Take your policy when you leave' },
      { title: 'Group Discounts', description: 'Reduced fees through group rates' },
      { title: 'Payroll Deductions', description: 'Convenient employer facilitation' },
    ],
    benefits: [
      'Individual policy ownership',
      'Maximum portability between jobs',
      'Group discount rates',
      'Payroll deduction convenience',
      `Annual tax deductions up to ${F.retirementDeductionCap}`,
    ],
    image: groupRaImage,
    imageKey: 'service-retirement-group-ras',
  },
  'annuity-products': {
    title: 'Annuity Products',
    description:
      'Income solutions for retiring employees including living, life, and blended annuities.',
    benefitsDescription:
      "Annuity products provide retiring employees with various income options to convert their accumulated retirement savings into sustainable retirement income. Options include living annuities for flexibility and growth, life annuities for guaranteed income, or blended solutions combining security with opportunity, tailored to each retiree's needs and risk appetite.",
    features: [
      { title: 'Living Annuities', description: 'Flexible income with investment control' },
      { title: 'Life Annuities', description: 'Guaranteed income for life' },
      { title: 'Blended Options', description: 'Combine guarantees with flexibility' },
      { title: 'Professional Planning', description: 'Tailored retirement income advice' },
    ],
    benefits: [
      'Multiple income solution options',
      'Living annuities with flexibility',
      'Life annuities with guarantees',
      'Blended annuity combinations',
      'Professional retirement income planning',
    ],
    image: annuityProductsImage,
    imageKey: 'service-retirement-annuity-products',
  },
};

export function RetirementPlanningPage() {
  useImagePreload([
    retirementHeroImage,
    retirementAnnuityImage,
    preservationImage,
    livingAnnuityImage,
    fixedAnnuityImage,
    blendedAnnuityImage,
    pensionFundImage,
    providentFundImage,
    groupRaImage,
    annuityProductsImage,
  ]);

  const seoData = getSEOData('retirement-planning');

  return (
    <ServicePageTemplate
      seoData={seoData}
      config={{
        seoKey: 'retirement-planning',
        hero: {
          badgeText: 'Retirement Planning Solutions',
          titleLine1: 'Secure Your',
          titleLine2: 'Financial Future',
          searchHeading: { lead: 'Retirement Planning', accent: 'in South Africa' },
          description:
            'Comprehensive retirement planning for individuals and businesses — from retirement annuities to pension funds, tailored to your goals.',
          heroImage: retirementHeroImage,
          heroImageKey: 'service-retirement-hero',
          heroImageAlt: 'Retired couple walking barefoot along a quiet beach at golden hour',
          statusLabel: 'Retirement Status',
          statusValue: 'Individuals & Businesses',
          quoteLink: '/get-quote/retirement-planning/contact',
          heroStyle: 'unified',
          stats: [
            { value: String(partnerLogos.length), label: 'Product Providers' },
            { value: '5', label: 'Individual Products' },
            { value: '4', label: 'Business Solutions' },
          ],
        },
        individuals: {
          badgeText: 'For Individuals',
          title: 'Retirement Solutions for Individuals',
          subtitle: 'Tailored retirement planning across every stage of your career and beyond.',
          tabIcons: INDIVIDUAL_TAB_ICONS,
          toggleOptions: individualToggleOptions,
          products: individualProducts,
          imageAltMap: {
            'retirement-annuities':
              'Self-employed architect reviewing her retirement savings at her desk',
            preservation: 'Man leaving an office building with his belongings as he changes jobs',
            'living-annuities': 'Retired woman tending the vegetables in her garden',
            'fixed-annuity': 'Elderly couple sharing a pot of tea on their stoep',
            'blended-annuity': 'Retired man cycling along a quiet road through the Winelands',
          },
          cardIcon: PiggyBank,
          cardLabel: 'Personal Retirement',
          quoteLink: '/get-quote/retirement-planning/contact',
        },
        business: {
          badgeText: 'For Businesses',
          title: 'Retirement Solutions for Businesses',
          subtitle: 'Structured retirement benefits that attract and retain talented employees.',
          tabIcons: BUSINESS_TAB_ICONS,
          toggleOptions: businessToggleOptions,
          products: businessProducts,
          imageAltMap: {
            'pension-funds': 'Employees listening to a retirement fund information session',
            'provident-funds': 'Logistics staff chatting during a break outside their workplace',
            'group-ras': 'Coffee roastery owner standing with her staff behind the counter',
            'annuity-products':
              'Colleagues congratulating a long-serving employee at his retirement farewell',
          },
          cardIcon: Briefcase,
          cardLabel: 'Business Retirement',
          quoteLink: '/get-quote/retirement-planning/contact',
        },
        partners: {
          logos: partnerLogos,
          heading: "We work with South Africa's leading retirement providers",
          subHeading: 'Trusted Retirement Partners',
        },
        form: {
          specialistType: 'retirement planning',
          selectLabel: 'Retirement Goal',
          selectPlaceholder: 'Select retirement goal',
          selectFieldName: 'retirementGoal',
          selectOptions: [
            { value: 'retirement-annuity', label: 'Retirement Annuity' },
            { value: 'preservation-fund', label: 'Preservation Fund' },
            { value: 'living-annuity', label: 'Living Annuity' },
            { value: 'pension-fund', label: 'Pension/Provident Fund' },
            { value: 'retirement-income', label: 'Retirement Income Planning' },
            { value: 'consultation', label: 'General Consultation' },
          ],
          textareaPlaceholder:
            'Tell us about your retirement goals and current savings situation...',
        },
        structuredDataServiceName: 'Retirement Planning',
        structuredDataServiceType: 'Retirement Planning Advisory',
        structuredDataOffers: [
          {
            name: 'Retirement Annuities',
            description: 'Tax-efficient long-term retirement savings with annual deductions.',
          },
          {
            name: 'Preservation Funds',
            description: 'Preserve and grow retirement benefits when changing jobs.',
          },
          {
            name: 'Living Annuities',
            description: 'Flexible retirement income with investment choice and control.',
          },
          { name: 'Fixed / Life Annuity', description: 'Guaranteed retirement income for life.' },
          {
            name: 'Blended Annuity',
            description: 'Combination of guaranteed income and investment growth.',
          },
          {
            name: 'Pension Funds',
            description: 'Employer-sponsored retirement benefits with tax advantages.',
          },
          {
            name: 'Provident Funds',
            description:
              'Employer-sponsored retirement savings, with vested rights on pre-2021 benefits.',
          },
          {
            name: 'Group Retirement Annuities',
            description: 'Employer-facilitated savings with individual ownership.',
          },
        ],
        breadcrumbs: [
          { name: 'Home', url: 'https://www.navigatewealth.co' },
          { name: 'Services', url: 'https://www.navigatewealth.co/services' },
          { name: 'Retirement Planning' },
        ],
        preloadImages: [],
        faqs: retirementPlanningFAQs,
        approach: {
          serviceName: 'How We Plan Your Retirement',
          headerDescription:
            'At Navigate Wealth, we follow a structured methodology to ensure your retirement strategy provides the income and security you need for a comfortable retirement.',
          steps: [
            {
              step: '1',
              title: 'Assess Your Position',
              icon: Search,
              description:
                'We analyse your current financial position, retirement goals, desired lifestyle, and existing provisions to identify gaps.',
              details: [
                'Current savings analysis',
                'Retirement income needs assessment',
                'Gap analysis and projections',
                'Risk appetite evaluation',
                'Tax position review',
              ],
              color: 'from-blue-500 to-indigo-600',
            },
            {
              step: '2',
              title: 'Design Your Strategy',
              icon: MessageSquare,
              description:
                'Based on your profile, we design a comprehensive retirement strategy with optimal product allocation and provider selection.',
              details: [
                'Customised retirement roadmap',
                'Product and provider comparison',
                'Tax-efficient structuring',
                'Contribution optimisation',
                'Risk management integration',
              ],
              color: 'from-green-500 to-emerald-600',
            },
            {
              step: '3',
              title: 'Implement & Review',
              icon: CheckCircle2,
              description:
                'We implement your strategy and provide ongoing monitoring with annual reviews to keep you on track for a secure retirement.',
              details: [
                'Seamless implementation',
                'Annual performance reviews',
                'Strategy adjustments',
                'Pre-retirement planning',
                'Retirement income optimisation',
              ],
              color: 'from-purple-500 to-violet-600',
            },
          ],
          summaryCards: [],
          commitmentText:
            'We only proceed when you fully understand your retirement strategy and are completely satisfied with the plan. Your retirement security is our priority.',
        },
      }}
    />
  );
}

export default RetirementPlanningPage;
