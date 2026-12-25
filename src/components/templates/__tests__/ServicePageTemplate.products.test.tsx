import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { Shield } from 'lucide-react';
import { ServicePageTemplate, type ServicePageConfig } from '../ServicePageTemplate';

vi.mock('../../../site/design', () => ({ SITE_DESIGN: 'legacy' }));
vi.mock('../../shared/useTabScroll', () => ({ useTabScroll: () => {} }));
vi.mock('../../modals/ConsultationModal', () => ({ ConsultationModal: () => null }));
vi.mock('../../modals/ThankYouModal', () => ({ ThankYouModal: () => null }));

function product(title: string) {
  return {
    title,
    description: title + ' details',
    benefitsDescription: 'Includes advice',
    features: [],
    benefits: [],
    image: '/sample.png',
  };
}

function range(title: string, first: string, second: string, quoteLink: string) {
  return {
    badgeText: title,
    title,
    subtitle: 'Choose a service',
    quoteLink,
    toggleOptions: [
      { id: 'a', label: first },
      { id: 'b', label: second },
    ],
    tabIcons: { a: Shield, b: Shield },
    products: { a: product(first), b: product(second) },
    imageAltMap: {},
    cardIcon: Shield,
    cardLabel: 'Compare',
  };
}

const config: ServicePageConfig = {
  seoKey: 'sample',
  hero: {
    badgeText: 'Cover',
    titleLine1: 'Explore',
    titleLine2: 'insurance',
    description: 'Consider your needs',
    heroImage: '/cover.png',
    heroImageAlt: 'Advice',
    statusLabel: 'Support',
    statusValue: 'Available',
    stats: [
      { label: 'Products', value: '4' },
      { label: 'Groups', value: '2' },
    ],
  },
  individuals: range('Individuals', 'Life cover', 'Income protection', '/get-quote/personal'),
  business: range('Businesses', 'Key person', 'Liability', '/get-quote/business'),
  partners: { logos: [] },
  form: {
    specialistType: 'cover',
    selectLabel: 'Product',
    selectPlaceholder: 'Choose',
    selectOptions: [],
    textareaPlaceholder: 'Details',
    selectFieldName: 'cover',
  },
  structuredDataOffers: [],
  structuredDataServiceType: 'Insurance',
  structuredDataServiceName: 'Cover',
  breadcrumbs: [],
  preloadImages: [],
};

it('wraps each product carousel independently and keeps quote links scoped to their section', () => {
  render(
    <MemoryRouter>
      <ServicePageTemplate
        config={config}
        seoData={{
          title: 'Cover',
          description: 'Options',
          keywords: 'insurance',
          canonicalUrl: 'https://example.test/cover',
          ogType: 'website',
        }}
      />
    </MemoryRouter>,
  );
  const region = (name: string) => within(screen.getByRole('region', { name }));
  const quote = (name: string) =>
    region(name).getByRole('link', { name: 'Get a Quote' }).getAttribute('href');
  expect(quote('Cover hero')).toBe('/get-quote');
  expect(screen.getByAltText('Advice').getAttribute('src')).toBe('/cover.png');

  const personal = region('Individuals');
  const business = region('Businesses');
  fireEvent.click(personal.getByRole('button', { name: 'Previous tab' }));
  expect(personal.getByRole('tab', { selected: true }).textContent).toBe('Income protection');
  expect(personal.getByAltText('Income protection')).toBeTruthy();
  expect(business.getByRole('heading', { name: 'Key person' })).toBeTruthy();
  fireEvent.click(business.getByRole('button', { name: 'Previous tab' }));
  expect(business.getByAltText('Liability')).toBeTruthy();
  expect(quote('Individuals')).toBe('/get-quote/personal');
  expect(quote('Businesses')).toBe('/get-quote/business');

  fireEvent.click(personal.getByRole('button', { name: 'Next tab' }));
  fireEvent.click(business.getByRole('button', { name: 'Next tab' }));
  expect(personal.getByText('Life cover details')).toBeTruthy();
  expect(business.getByText('Key person details')).toBeTruthy();
});
