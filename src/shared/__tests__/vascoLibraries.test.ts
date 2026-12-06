import { describe, it, expect } from 'vitest';
import {
  VASCO_LIBRARIES,
  VASCO_SURFACE_IDS,
  libraryOfScope,
  scopeOfLibrary,
} from '../vasco-libraries';

describe('Vasco knowledge libraries', () => {
  it('names three libraries, widest audience first', () => {
    expect(VASCO_LIBRARIES.map((library) => library.id)).toEqual(['general', 'advanced', 'team']);
  });

  it('saves each library as a scope that reads back as the same library', () => {
    for (const { id } of VASCO_LIBRARIES) {
      expect(libraryOfScope(scopeOfLibrary(id))).toBe(id);
    }
    expect(scopeOfLibrary('general')).toBe('all');
    expect(scopeOfLibrary('advanced')).toEqual([VASCO_SURFACE_IDS.portal, VASCO_SURFACE_IDS.team]);
    expect(scopeOfLibrary('team')).toEqual([VASCO_SURFACE_IDS.team]);
  });

  it('files existing entries by the widest audience that can read them', () => {
    expect(libraryOfScope(undefined)).toBe('general');
    expect(libraryOfScope(null)).toBe('general');
    expect(libraryOfScope('all')).toBe('general');
    expect(libraryOfScope([VASCO_SURFACE_IDS.public, VASCO_SURFACE_IDS.team])).toBe('general');
    expect(libraryOfScope([VASCO_SURFACE_IDS.portal])).toBe('advanced');
    expect(libraryOfScope([VASCO_SURFACE_IDS.team])).toBe('team');
    // Scoped to assistants that are not Vasco surfaces: nobody client-facing reads it.
    expect(libraryOfScope(['will-planner'])).toBe('team');
    expect(libraryOfScope([])).toBe('team');
  });
});
