import { describe, expect, it } from 'vitest';
import {
  DESKTOP_NAV,
  PHONE_NAV,
  initialsOf,
  placeFor,
  showsTabBar,
  unreadLabel,
} from '../portalNav';

describe('the portal’s places', () => {
  it('puts every route the old eight-tab bar reached under one of them', () => {
    expect(placeFor('/dashboard')).toBe('home');
    expect(placeFor('/products-services-dashboard')).toBe('policies');
    expect(placeFor('/dashboard/risk-management')).toBe('policies');
    expect(placeFor('/transactions-documents')).toBe('documents');
    expect(placeFor('/e-signatures')).toBe('documents');
    expect(placeFor('/history')).toBe('documents');
    expect(placeFor('/communication')).toBe('messages');
    expect(placeFor('/profile')).toBe('profile');
    expect(placeFor('/security')).toBe('profile');
    expect(placeFor('/ai-advisor')).toBe('vasco');
  });

  it('does not light a tab for a route outside the portal', () => {
    expect(placeFor('/about')).toBeNull();
    expect(placeFor('/dashboardish')).toBeNull();
  });

  it('gives a phone and a desktop the same routes, Messages on the phone’s top bar', () => {
    const desktop = new Set(DESKTOP_NAV.map((i) => i.path));
    const phone = new Set(PHONE_NAV.map((i) => i.path));
    expect(DESKTOP_NAV.map((i) => i.label)).toEqual([
      'Home',
      'Policies',
      'Documents',
      'Messages',
      'Profile',
    ]);
    expect(PHONE_NAV.map((i) => i.label)).toEqual([
      'Home',
      'Policies',
      'Vasco',
      'Documents',
      'Profile',
    ]);
    for (const path of desktop) {
      if (path !== '/communication') expect(phone.has(path)).toBe(true);
    }
  });

  it('keeps the bottom bar off the will builder, whose own footer sits there', () => {
    expect(showsTabBar('/dashboard/estate-planning/will')).toBe(false);
    expect(showsTabBar('/dashboard')).toBe(true);
  });
});

describe('initials and the unread count', () => {
  it('reads initials from the name, or the email without one', () => {
    expect(initialsOf({ firstName: 'Thandi', lastName: 'Mokoena' })).toBe('TM');
    expect(initialsOf({ email: 'sipho@example.com' })).toBe('S');
    expect(initialsOf({})).toBe('NW');
  });

  it('shows no count at nought and caps it at 99+', () => {
    expect(unreadLabel(0)).toBeNull();
    expect(unreadLabel(2)).toBe('2');
    expect(unreadLabel(140)).toBe('99+');
  });
});
