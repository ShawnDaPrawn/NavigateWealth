/**
 * InvestmentManagementPage — Aligned to RiskManagementPage v3 template
 * via ServicePageTemplate.
 */

import React from 'react';
import { useImagePreload } from '../../hooks/useImagePreload';
import { getSEOData, investmentManagementFAQs } from '../seo/seo-config';
import { ServicePageTemplate, type CoverContent } from '../templates/ServicePageTemplate';
import {
  TrendingUp,
  PieChart,
  BarChart3,
  Target,
  Globe,
  Building,
  Shield,
  Briefcase,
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
} from '../shared/assets/provider-logos';
import { getOptimizedFallbackUrl } from '../../utils/optimizedImages';
import { SERVICE_FIGURES as F } from './servicePageFigures';

// Photographs: one generated series for the eight service pages, served as the
// optimised variants in public/img/optimized (sources in src/assets/service-pages).
const heroImage = getOptimizedFallbackUrl('service-investment-hero');
const unitTrustImage = getOptimizedFallbackUrl('service-investment-unit-trusts');
const taxFreeSavingsImage = getOptimizedFallbackUrl('service-investment-tax-free-savings');
const offshoreUnitTrustsImage = getOptimizedFallbackUrl('service-investment-offshore-unit-trusts');
const endowmentsImage = getOptimizedFallbackUrl('service-investment-endowments');
const offshoreEndowmentsImage = getOptimizedFallbackUrl('service-investment-offshore-endowments');
const corporateImage = getOptimizedFallbackUrl('service-investment-corporate');
const cashManagementImage = getOptimizedFallbackUrl('service-investment-cash-management');
const treasuryImage = getOptimizedFallbackUrl('service-investment-treasury');

// ── Partner logos ─────────────────────────────────────────────────────────────

const partnerLogos = [
  { id: 'allan-gray', name: 'Allan Gray', logo: allanGrayLogo, est: '1973' },
  { id: 'sygnia', name: 'Sygnia', logo: sygniaLogo, est: '2003' },
  { id: 'discovery', name: 'Discovery', logo: discoveryLogo, est: '1992' },
  { id: 'liberty', name: 'Liberty', logo: libertyLogo, est: '1957' },
  { id: 'stanlib', name: 'Stanlib', logo: stanlibLogo, est: '2002' },
  { id: 'inn8', name: 'INN8', logo: inn8Logo, est: '2018' },
  { id: 'old-mutual', name: 'Old Mutual', logo: oldMutualLogo, est: '1845' },
  { id: 'sanlam', name: 'Sanlam', logo: sanlamLogo, est: '1918' },
  { id: 'momentum', name: 'Momentum', logo: momentumLogo, est: '1966' },
  { id: 'just', name: 'JUST', logo: justLogo, est: '2014' },
];

// ── Individual products ───────────────────────────────────────────────────────

const INDIVIDUAL_TAB_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  'unit-trust': PieChart,
  'tax-free-savings': Shield,
  'offshore-unit-trusts': Globe,
  endowments: Target,
  'offshore-endowments': BarChart3,
};

const individualToggleOptions = [
  { id: 'unit-trust', label: 'Unit Trusts' },
  { id: 'tax-free-savings', label: 'Tax Free Savings' },
  { id: 'offshore-unit-trusts', label: 'Offshore Unit Trusts' },
  { id: 'endowments', label: 'Endowments' },
  { id: 'offshore-endowments', label: 'Offshore Endowments' },
];

const individualProducts: Record<string, CoverContent> = {
  'unit-trust': {
    title: 'Unit Trusts',
    description:
      'Professionally managed collective investment schemes with diversified portfolios.',
    benefitsDescription:
      'Unit trusts provide access to professionally managed investment portfolios with instant diversification across asset classes, sectors, and geographies. These collective investment schemes pool funds from multiple investors, allowing you to benefit from economies of scale, professional fund management, and daily liquidity while maintaining low minimum investment requirements.',
    features: [
      {
        title: 'Professional Management',
        description: 'Expert fund managers optimise your portfolio',
      },
      { title: 'Instant Diversification', description: 'Spread across asset classes and sectors' },
      { title: 'Daily Liquidity', description: 'Access your funds with daily pricing' },
      { title: 'Low Minimums', description: 'Start investing with small amounts' },
    ],
    benefits: [
      'Professional fund management',
      'Instant portfolio diversification',
      'Low minimum investment amounts',
      'Daily liquidity and pricing',
      'Access to diverse asset classes',
    ],
    image: unitTrustImage,
    imageKey: 'service-investment-unit-trusts',
  },
  'tax-free-savings': {
    title: 'Tax Free Savings',
    description: `Tax-efficient investment accounts with ${F.tfsaAnnualLimit} annual and ${F.tfsaLifetimeLimit} lifetime limits.`,
    benefitsDescription: `Tax Free Savings Accounts offer exceptional tax benefits with no tax on interest, dividends, or capital gains. With an annual contribution limit of ${F.tfsaAnnualLimit} and a lifetime limit of ${F.tfsaLifetimeLimit}, these accounts provide a powerful wealth-building tool for long-term investors. Contributions above either limit are taxed at ${F.tfsaExcessPenalty}, and money you withdraw does not restore your limits.`,
    features: [
      { title: 'Zero Tax', description: 'No tax on interest, dividends, or capital gains' },
      { title: 'Annual Limit', description: `${F.tfsaAnnualLimit} contribution per year` },
      { title: 'Lifetime Limit', description: `${F.tfsaLifetimeLimit} total contributions` },
      { title: 'Flexible Investments', description: 'Choose from a range of investment options' },
    ],
    benefits: [
      'Zero tax on investment returns',
      `${F.tfsaAnnualLimit} annual contribution limit`,
      `${F.tfsaLifetimeLimit} lifetime contribution limit`,
      'Flexible investment choices',
      'Ideal for long-term wealth building',
    ],
    image: taxFreeSavingsImage,
    imageKey: 'service-investment-tax-free-savings',
  },
  'offshore-unit-trusts': {
    title: 'Offshore Unit Trusts',
    description: 'Global investment exposure through international unit trust funds.',
    benefitsDescription: `Offshore unit trusts provide diversification beyond South African borders, offering exposure to developed markets, global currencies, and international investment opportunities. Investing abroad reduces your reliance on the local economy and the rand, and opens up companies and industries that are not listed in South Africa. You can invest directly offshore using your annual allowances (${F.offshoreDiscretionaryAllowance} without tax clearance, and a further ${F.offshoreInvestmentAllowance} with a SARS tax compliance PIN), or in rands through feeder funds.`,
    features: [
      { title: 'Global Markets', description: 'Access developed and emerging economies' },
      {
        title: 'Currency Diversification',
        description: 'Hold assets beyond the South African rand',
      },
      { title: 'International Managers', description: 'World-class fund management expertise' },
      { title: 'Lower Concentration Risk', description: 'Reduce reliance on one economy' },
    ],
    benefits: [
      'Global market diversification',
      'Currency diversification benefits',
      'Access to international managers',
      'Less reliance on the local economy',
      'Exposure to developed economies',
    ],
    image: offshoreUnitTrustsImage,
    imageKey: 'service-investment-offshore-unit-trusts',
  },
  endowments: {
    title: 'Endowments',
    description: `Investment policies taxed at a flat ${F.endowmentIncomeRate}, suited to investors on a higher marginal tax rate.`,
    benefitsDescription: `Endowment policies combine investment growth with tax efficiency and estate planning benefits. The insurer pays the tax inside the policy, at a flat ${F.endowmentIncomeRate} on income and an effective ${F.endowmentCapitalGainsRate} on capital gains, which favours investors whose marginal tax rate is above ${F.endowmentIncomeRate}. Proceeds are paid out with no further tax in your hands, and access is restricted for the first five years. With a beneficiary nominated, proceeds are paid directly to them without waiting for the estate to be wound up and without executor's fees, although estate duty can still apply.`,
    features: [
      {
        title: 'Tax Efficiency',
        description: `Flat ${F.endowmentIncomeRate} on income, ${F.endowmentCapitalGainsRate} on capital gains`,
      },
      { title: 'Estate Benefits', description: 'Paid directly to your nominated beneficiaries' },
      { title: 'Five-Year Term', description: 'Restricted access for the first five years' },
      { title: 'Investment Flexibility', description: 'Range of underlying investment choices' },
    ],
    benefits: [
      `Flat ${F.endowmentIncomeRate} tax rate inside the policy`,
      'No further tax on proceeds paid to you',
      'Paid directly to nominated beneficiaries',
      "No executor's fees on proceeds",
      'Investment flexibility within wrapper',
    ],
    image: endowmentsImage,
    imageKey: 'service-investment-endowments',
  },
  'offshore-endowments': {
    title: 'Offshore Endowments',
    description:
      'International endowment structures combining global exposure with tax efficiency.',
    benefitsDescription:
      'Offshore endowments combine the tax treatment of an endowment with international investment exposure and currency diversification. The insurer pays the tax inside the policy and handles the reporting, so there is no offshore tax return to manage, and nominating beneficiaries can avoid the need for a foreign will, foreign probate and inheritance taxes in other countries.',
    features: [
      { title: 'Global Exposure', description: 'Access international markets and currencies' },
      { title: 'Tax Benefits', description: 'Favourable tax treatment on returns' },
      { title: 'Estate Planning', description: 'Simplified succession and transfer' },
      { title: 'Simpler Administration', description: 'Tax paid and reported inside the policy' },
    ],
    benefits: [
      'Global investment exposure',
      'Tax-efficient structure',
      'Currency diversification',
      'Estate planning benefits',
      'Can avoid foreign probate for beneficiaries',
    ],
    image: offshoreEndowmentsImage,
    imageKey: 'service-investment-offshore-endowments',
  },
};

// ── Business products ─────────────────────────────────────────────────────────

const BUSINESS_TAB_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  corporate: Building,
  'cash-management': TrendingUp,
  treasury: Briefcase,
};

const businessToggleOptions = [
  { id: 'corporate', label: 'Corporate Funds' },
  { id: 'cash-management', label: 'Cash Management' },
  { id: 'treasury', label: 'Treasury Management' },
];

const businessProducts: Record<string, CoverContent> = {
  corporate: {
    title: 'Corporate Investments',
    description: 'Professional management of company surplus funds and cash reserves.',
    benefitsDescription:
      'Corporate investment management optimizes returns on company surplus funds while maintaining appropriate liquidity for operational requirements. Our approach balances growth objectives with capital preservation, ensuring corporate cash generates meaningful returns without compromising business operations.',
    features: [
      { title: 'Return Optimisation', description: 'Maximise returns on surplus corporate funds' },
      { title: 'Professional Management', description: 'Dedicated fund management expertise' },
      { title: 'Liquidity Solutions', description: 'Balance growth with operational needs' },
      { title: 'Performance Reporting', description: 'Regular detailed investment reports' },
    ],
    benefits: [
      'Enhanced corporate returns',
      'Professional fund management',
      'Liquidity management solutions',
      'Risk-adjusted strategies',
      'Regular performance reporting',
    ],
    image: corporateImage,
    imageKey: 'service-investment-corporate',
  },
  'cash-management': {
    title: 'Cash Management',
    description: 'Optimize business cash flows and maximize returns on idle corporate funds.',
    benefitsDescription:
      'Cash management solutions help businesses optimize their cash positions while maintaining liquidity for operational needs. Our approach ensures that idle funds generate competitive returns through money market instruments, call deposits, and short-term fixed income securities, while maintaining immediate access when cash is required.',
    features: [
      {
        title: 'Idle Cash Returns',
        description: 'Competitive rates on overnight and call deposits',
      },
      { title: 'Operational Liquidity', description: 'Immediate access when cash is needed' },
      { title: 'Money Market', description: 'Short-term fixed income instruments' },
      { title: 'Cash Optimisation', description: 'Professional cash flow management' },
    ],
    benefits: [
      'Maximize returns on idle cash',
      'Maintain operational liquidity',
      'Short-term investment solutions',
      'Daily access to funds',
      'Professional cash optimization',
    ],
    image: cashManagementImage,
    imageKey: 'service-investment-cash-management',
  },
  treasury: {
    title: 'Treasury Management',
    description: 'Strategic management of business cash flows and working capital.',
    benefitsDescription:
      'Treasury management provides sophisticated cash flow optimization and working capital solutions for businesses. Our approach ensures optimal liquidity management while maximizing returns on excess cash, supporting business operations and growth initiatives through strategic financial planning.',
    features: [
      {
        title: 'Cash Flow Planning',
        description: 'Strategic cash flow forecasting and management',
      },
      { title: 'Working Capital', description: 'Optimise working capital efficiency' },
      { title: 'Risk Management', description: 'Manage liquidity and interest rate risk' },
      { title: 'Growth Support', description: 'Capital allocation for business initiatives' },
    ],
    benefits: [
      'Cash flow optimization',
      'Working capital efficiency',
      'Liquidity risk management',
      'Return enhancement strategies',
      'Operational support solutions',
    ],
    image: treasuryImage,
    imageKey: 'service-investment-treasury',
  },
};

// ── Page Component ────────────────────────────────────────────────────────────

export function InvestmentManagementPage() {
  useImagePreload([
    heroImage,
    unitTrustImage,
    taxFreeSavingsImage,
    offshoreUnitTrustsImage,
    endowmentsImage,
    offshoreEndowmentsImage,
    corporateImage,
    cashManagementImage,
    treasuryImage,
  ]);

  const seoData = getSEOData('investment-management');

  return (
    <ServicePageTemplate
      seoData={seoData}
      config={{
        seoKey: 'investment-management',
        hero: {
          badgeText: 'Investment Management Solutions',
          titleLine1: 'Grow Your Wealth',
          titleLine2: 'Professionally',
          searchHeading: { lead: 'Investment Management', accent: 'in South Africa' },
          description:
            "Expert investment management to build and preserve your wealth over time — with access to South Africa's leading fund managers.",
          heroImage: heroImage,
          heroImageKey: 'service-investment-hero',
          heroImageAlt: 'Father and son planting a young olive tree together in a sunny garden',
          statusLabel: 'Investment Status',
          statusValue: 'Individuals & Businesses',
          quoteLink: '/get-quote/investment-management/contact',
          heroStyle: 'unified',
          stats: [
            { value: String(partnerLogos.length), label: 'Investment Providers' },
            { value: '5', label: 'Investment Types' },
            { value: '3', label: 'Business Solutions' },
          ],
        },
        individuals: {
          badgeText: 'For Individuals',
          title: 'Investment Solutions for Individuals',
          subtitle: 'Professional investment management tailored to your goals and risk profile.',
          tabIcons: INDIVIDUAL_TAB_ICONS,
          toggleOptions: individualToggleOptions,
          products: individualProducts,
          imageAltMap: {
            'unit-trust': 'Woman reviewing her investments on a laptop at her desk at home',
            'tax-free-savings':
              'Mother and daughter setting up a savings plan together at the kitchen table',
            'offshore-unit-trusts':
              'Couple in an airport lounge at dawn, looking out at an aircraft',
            endowments: 'Older couple reading a policy document together before signing it',
            'offshore-endowments': 'Woman reading papers on a balcony overlooking the sea',
          },
          cardIcon: TrendingUp,
          cardLabel: 'Personal Investments',
          quoteLink: '/get-quote/investment-management/contact',
        },
        business: {
          badgeText: 'For Businesses',
          title: 'Investment Management for Businesses',
          subtitle: 'Strategic investment solutions to optimize corporate finances.',
          tabIcons: BUSINESS_TAB_ICONS,
          toggleOptions: businessToggleOptions,
          products: businessProducts,
          imageAltMap: {
            corporate: 'Two business owners talking at a boardroom window overlooking the city',
            'cash-management':
              "Finance manager checking the business's cash position in a warehouse office",
            treasury: 'Two finance executives reviewing liquidity schedules in a meeting room',
          },
          cardIcon: Briefcase,
          cardLabel: 'Business Investments',
          quoteLink: '/get-quote/investment-management/contact',
        },
        partners: {
          logos: partnerLogos,
          heading: "We work with South Africa's leading investment managers",
          subHeading: 'Trusted Investment Partners',
        },
        form: {
          specialistType: 'investment',
          selectLabel: 'Investment Goal',
          selectPlaceholder: 'Select investment goal',
          selectFieldName: 'investmentGoal',
          selectOptions: [
            { value: 'unit-trusts', label: 'Unit Trust Portfolios' },
            { value: 'discretionary', label: 'Discretionary Portfolio' },
            { value: 'offshore', label: 'Offshore Investments' },
            { value: 'shares', label: 'Share Portfolio' },
            { value: 'fixed-income', label: 'Fixed Income' },
            { value: 'corporate', label: 'Corporate Investments' },
            { value: 'consultation', label: 'General Consultation' },
          ],
          textareaPlaceholder: 'Tell us about your investment goals and risk tolerance...',
        },
        structuredDataServiceName: 'Investment Management',
        structuredDataServiceType: 'Investment Advisory',
        structuredDataOffers: [
          {
            name: 'Unit Trusts',
            description:
              'Professionally managed collective investment schemes with diversified portfolios.',
          },
          {
            name: 'Tax Free Savings',
            description: `Tax-efficient accounts with ${F.tfsaAnnualLimit} annual and ${F.tfsaLifetimeLimit} lifetime limits.`,
          },
          {
            name: 'Offshore Unit Trusts',
            description: 'Global investment exposure through international unit trust funds.',
          },
          {
            name: 'Endowments',
            description: 'Tax-efficient investment wrappers with estate planning benefits.',
          },
          {
            name: 'Offshore Endowments',
            description:
              'International endowment structures with global exposure and tax efficiency.',
          },
          {
            name: 'Corporate Investments',
            description: 'Professional management of company surplus funds.',
          },
          {
            name: 'Cash Management',
            description: 'Optimize business cash flows and maximize returns on idle funds.',
          },
          {
            name: 'Treasury Management',
            description: 'Strategic management of business cash flows and working capital.',
          },
        ],
        breadcrumbs: [
          { name: 'Home', url: 'https://www.navigatewealth.co' },
          { name: 'Services', url: 'https://www.navigatewealth.co/services' },
          { name: 'Investment Management' },
        ],
        preloadImages: [
          heroImage,
          unitTrustImage,
          taxFreeSavingsImage,
          offshoreUnitTrustsImage,
          endowmentsImage,
          offshoreEndowmentsImage,
          corporateImage,
          cashManagementImage,
          treasuryImage,
        ],
        faqs: investmentManagementFAQs,
        approach: {
          serviceName: 'How We Manage Your Investments',
          headerDescription:
            'At Navigate Wealth, we follow a structured methodology to ensure your investment strategy aligns with your financial goals, risk appetite, and time horizon.',
          steps: [
            {
              step: '1',
              title: 'Analyse & Profile',
              icon: Search,
              description:
                'We conduct a comprehensive analysis of your financial goals, risk tolerance, and investment time horizon.',
              details: [
                'Financial goals assessment',
                'Risk profiling',
                'Time horizon mapping',
                'Current portfolio review',
                'Liquidity needs analysis',
              ],
              color: 'from-blue-500 to-indigo-600',
            },
            {
              step: '2',
              title: 'Strategy Development',
              icon: MessageSquare,
              description:
                'Based on your profile, we design a tailored investment strategy with optimal asset allocation across multiple providers.',
              details: [
                'Asset allocation design',
                'Provider comparison',
                'Fee optimisation',
                'Tax-efficient structuring',
                'Diversification strategy',
              ],
              color: 'from-green-500 to-emerald-600',
            },
            {
              step: '3',
              title: 'Execute & Monitor',
              icon: CheckCircle2,
              description:
                'We implement your strategy and provide ongoing monitoring with regular reviews to ensure continued alignment with your goals.',
              details: [
                'Portfolio implementation',
                'Performance monitoring',
                'Regular rebalancing',
                'Quarterly reviews',
                'Ongoing advice and support',
              ],
              color: 'from-purple-500 to-violet-600',
            },
          ],
          summaryCards: [],
          commitmentText:
            'We only proceed when you fully understand your investment strategy and are completely satisfied with the approach. Your financial goals drive every decision we make.',
        },
      }}
    />
  );
}

export default InvestmentManagementPage;
