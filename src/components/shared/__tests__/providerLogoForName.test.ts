/**
 * The logo for a provider as its name is stored on a policy: "Allan Gray",
 * "Discovery Health", "Hollard " with a trailing space. A provider the
 * registry has no logo for gets undefined, so the caller writes its name.
 */
import { describe, it, expect } from 'vitest';
import { providerLogoForName } from '../assets/provider-logos';

const logos = {
  'allan-gray': 'allan-gray.png',
  discovery: 'discovery.png',
  hollard: 'hollard.png',
  'old-mutual': 'old-mutual.png',
};

describe('providerLogoForName', () => {
  it('matches the stored name on its slug, whatever the case and spacing', () => {
    expect(providerLogoForName('Allan Gray', logos)).toBe('allan-gray.png');
    expect(providerLogoForName('Hollard ', logos)).toBe('hollard.png');
    expect(providerLogoForName('OLD MUTUAL', logos)).toBe('old-mutual.png');
  });

  it('matches a name that starts with a known provider', () => {
    expect(providerLogoForName('Discovery Health', logos)).toBe('discovery.png');
  });

  it('gives nothing for a provider without a logo, or no name', () => {
    expect(providerLogoForName('Ninety One', logos)).toBeUndefined();
    expect(providerLogoForName('Allan', logos)).toBeUndefined();
    expect(providerLogoForName('', logos)).toBeUndefined();
    expect(providerLogoForName(undefined, logos)).toBeUndefined();
  });
});
