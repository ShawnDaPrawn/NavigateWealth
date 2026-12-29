import { describe, expect, it } from 'vitest';
import { emptyAdverseMedia } from '../adverseMedia';
import {
  BENEFICIAL_OWNER_THRESHOLD,
  beneficialOwners,
  emptyEntityDetails,
  emptyRelatedPerson,
  entityHasForeignPep,
  entityIdOfSubject,
  entityPepCategory,
  entityRescreenSubjects,
  entityScreeningSubjects,
  isEntityKind,
  ownershipIncomplete,
  unscreenedParties,
  roleLabel,
  validateEntityDetails,
  validateRelatedPerson,
  type ComplianceEntity,
  type EntityKind,
  type RelatedPerson,
} from '../entities';
import {
  emptyIdentity,
  finaliseBlockers,
  pepCategoryOf,
  reportSteps,
  requirementRows,
  type RiskReport,
} from '../riskReport';
import { scoreAnswers, validateRmcpConfig, type RmcpAnswers, type RmcpFramework } from '../rmcp';
import { defaultRmcpConfig } from '../rmcpDefaults';

let seq = 0;
const person = (patch: Partial<RelatedPerson>): RelatedPerson => ({
  ...emptyRelatedPerson(`p${++seq}`),
  fullName: `Person ${seq}`,
  ...patch,
});

const entity = (
  kind: EntityKind,
  relatedPersons: RelatedPerson[],
  patch: Partial<ComplianceEntity> = {},
): ComplianceEntity => ({
  ...emptyEntityDetails(kind),
  id: 'e1',
  name: kind === 'company' ? 'Acme Trading (Pty) Ltd' : 'The Acme Family Trust',
  entityType: kind === 'company' ? 'Private company' : 'Inter vivos (family) trust',
  status: 'active',
  relatedPersons,
  createdAt: '2026-11-01T00:00:00.000Z',
  createdBy: 'Thandi',
  updatedAt: '2026-11-01T00:00:00.000Z',
  updatedBy: 'Thandi',
  ...patch,
});

const holder = (percentage: number | null, patch: Partial<RelatedPerson> = {}) =>
  person({ roles: ['shareholder'], percentage, holding: 'direct', ...patch });

describe('beneficialOwners: a company', () => {
  it('uses the 5% threshold of PCC 59', () => {
    expect(BENEFICIAL_OWNER_THRESHOLD).toBe(5);
  });

  it('names every natural person holding 5% or more, and nobody under it', () => {
    const result = beneficialOwners(
      entity('company', [
        holder(60, { fullName: 'Ayanda' }),
        holder(35.5, { fullName: 'Bongi' }),
        holder(4.5, { fullName: 'Cebo' }),
        person({ roles: ['director'], fullName: 'Dudu' }),
      ]),
    );
    expect(result.tier).toBe('ownership');
    expect(result.owners.map((o) => o.person.fullName)).toEqual(['Ayanda', 'Bongi']);
    expect(result.owners[0].basis).toBe('Holds 60% directly');
    expect(result.owners[1].percentage).toBe(35.5);
    expect(result.gaps).toEqual([]);
  });

  it('counts exactly 5% as a beneficial owner', () => {
    const result = beneficialOwners(entity('company', [holder(5), holder(95)]));
    expect(result.owners).toHaveLength(2);
  });

  it('counts an indirect holder, and leaves indirect holdings out of the total', () => {
    const result = beneficialOwners(
      entity('company', [
        holder(100, { personType: 'company', fullName: 'Holdco', behind: 'Owned by Zola' }),
        holder(100, { fullName: 'Zola', holding: 'indirect' }),
      ]),
    );
    expect(result.tier).toBe('ownership');
    expect(result.owners.map((o) => o.basis)).toEqual(['Holds 100% indirectly']);
    expect(result.gaps).toEqual([]);
  });

  it('falls to those who exercise control when nobody holds enough', () => {
    const result = beneficialOwners(
      entity('company', [
        ...Array.from({ length: 25 }, () => holder(4)),
        person({ roles: ['controller'], fullName: 'Controller' }),
        person({ roles: ['senior-official'], fullName: 'Chief executive' }),
      ]),
    );
    expect(result.tier).toBe('control');
    expect(result.owners.map((o) => o.person.fullName)).toEqual(['Controller']);
  });

  it('falls to the senior managing official last', () => {
    const result = beneficialOwners(
      entity('company', [
        person({ roles: ['director'] }),
        person({ roles: ['senior-official', 'director'], fullName: 'Chief executive' }),
      ]),
    );
    expect(result.tier).toBe('senior-official');
    expect(result.owners[0].basis).toBe('Senior managing official');
  });

  it('says so when nobody is identified', () => {
    const result = beneficialOwners(entity('company', [person({ roles: ['director'] })]));
    expect(result.tier).toBe('none');
    expect(result.owners).toEqual([]);
    expect(result.gaps[0]).toContain('No beneficial owner is identified');
  });

  it('flags holdings that do not add up to 100%', () => {
    const under = beneficialOwners(entity('company', [holder(40), holder(30)]));
    expect(under.gaps).toEqual([
      'Direct holdings add up to 70%. The other 30% is not accounted for.',
    ]);
    const over = beneficialOwners(entity('company', [holder(80), holder(40)]));
    expect(over.gaps[0]).toContain('more than 100%');
  });

  it('flags a shareholder with no percentage', () => {
    const result = beneficialOwners(
      entity('company', [holder(100), holder(null, { fullName: 'Vusi' })]),
    );
    expect(result.gaps).toContain('Vusi has no percentage recorded.');
  });

  it('flags an owner that is a company or trust with nothing behind it', () => {
    const result = beneficialOwners(
      entity('company', [
        holder(50, { fullName: 'Ayanda' }),
        holder(50, { fullName: 'Offshore Holdings Ltd', personType: 'company' }),
      ]),
    );
    expect(result.owners.map((o) => o.person.fullName)).toEqual(['Ayanda']);
    expect(result.gaps.join(' ')).toContain('Offshore Holdings Ltd is a company');
    expect(ownershipIncomplete(entity('company', [holder(50), holder(50)]))).toBe(true);
  });

  it('never counts a legal person as a beneficial owner', () => {
    const result = beneficialOwners(
      entity('company', [holder(100, { personType: 'trust', behind: 'The founder is Sipho' })]),
    );
    expect(result.tier).toBe('none');
  });
});

describe('beneficialOwners: a trust', () => {
  it('counts the founder, every trustee, named beneficiaries and anyone with control', () => {
    const result = beneficialOwners(
      entity('trust', [
        person({ roles: ['founder', 'trustee'], fullName: 'Founder' }),
        person({ roles: ['trustee'], fullName: 'Trustee' }),
        person({ roles: ['beneficiary'], fullName: 'Child' }),
        person({ roles: ['controller'], fullName: 'Protector' }),
        person({ roles: ['acting'], fullName: 'Accountant' }),
      ]),
    );
    expect(result.tier).toBe('trust');
    expect(result.owners.map((o) => o.person.fullName)).toEqual([
      'Founder',
      'Trustee',
      'Child',
      'Protector',
    ]);
    expect(result.owners[0].basis).toBe('Founder, Trustee');
    expect(result.owners[3].basis).toBe('Protector or other person with control');
    expect(result.gaps).toEqual([]);
  });

  it('flags a missing founder, trustee and beneficiaries', () => {
    const result = beneficialOwners(entity('trust', [person({ roles: ['acting'] })]));
    expect(result.tier).toBe('none');
    expect(result.gaps).toHaveLength(4);
    expect(result.gaps.join(' ')).toContain('No founder is recorded.');
    expect(result.gaps.join(' ')).toContain('No trustee is recorded.');
  });

  it('accepts a described class of beneficiaries in place of names', () => {
    const result = beneficialOwners(
      entity('trust', [person({ roles: ['founder'] }), person({ roles: ['trustee'] })], {
        beneficiariesDetermined: 'The founder’s descendants, at the trustees’ discretion',
      }),
    );
    expect(result.gaps).toEqual([]);
  });

  it('flags a corporate trustee with nothing behind it', () => {
    const result = beneficialOwners(
      entity('trust', [
        person({ roles: ['founder'] }),
        person({ roles: ['trustee'], personType: 'company', fullName: 'Trustco' }),
        person({ roles: ['beneficiary'] }),
      ]),
    );
    expect(result.gaps.join(' ')).toContain('Trustco is a company');
    expect(result.owners).toHaveLength(2);
  });
});

describe('the people behind an entity', () => {
  it('words a politically exposed person for the report, a foreign one first', () => {
    const subject = entity('company', [
      person({
        roles: ['director'],
        fullName: 'Lindiwe',
        pep: true,
        pepCategory: 'Domestic politically exposed person',
      }),
      person({
        roles: ['shareholder'],
        fullName: 'Pierre',
        pep: true,
        pepCategory: 'Foreign politically exposed person',
      }),
    ]);
    expect(entityPepCategory(subject)).toBe(
      'Foreign politically exposed person (Lindiwe, director; Pierre, shareholder or member)',
    );
    expect(entityHasForeignPep(subject)).toBe(true);
    expect(entityPepCategory(entity('company', [person({ roles: ['director'] })]))).toBe('');
    expect(entityPepCategory(null)).toBe('');
  });

  it('screens the entity under both names, then every related person', () => {
    const subjects = entityScreeningSubjects(
      entity(
        'company',
        [
          person({
            roles: ['director', 'shareholder'],
            fullName: 'Ayanda Zulu',
            idNumber: '8001015009087',
            dateOfBirth: '1980-01-01',
          }),
          person({
            roles: ['shareholder'],
            fullName: 'Holdco',
            personType: 'company',
            idNumber: '2001/1',
          }),
          person({ roles: ['director'], fullName: '  ' }),
        ],
        { tradingName: 'Acme' },
      ),
    );
    expect(subjects).toHaveLength(3);
    expect(subjects[0]).toMatchObject({
      name: 'Acme Trading (Pty) Ltd',
      aliases: ['Acme'],
      party: { personId: '', role: 'Company' },
    });
    expect(subjects[1]).toMatchObject({
      name: 'Ayanda Zulu',
      dob: '1980-01-01',
      idNumber: '8001015009087',
      party: { role: 'Director, Shareholder or member' },
    });
    expect(subjects[2].idNumber).toBeUndefined();
  });

  it('re-screens active entities and the people not already screened as clients or staff', () => {
    const linked = person({ roles: ['director'], fullName: 'A client', linkedId: 'client-1' });
    const other = person({ roles: ['shareholder'], fullName: 'Someone else' });
    const subjects = entityRescreenSubjects(
      [
        entity('company', [linked, other]),
        entity('trust', [person({ roles: ['trustee'] })], { id: 'e2', status: 'ended' }),
      ],
      new Set(['client-1']),
    );
    expect(subjects.map((s) => s.id)).toEqual(['e1', `e1~${other.id}`]);
    expect(subjects[1].label).toBe(
      'Someone else (shareholder or member of Acme Trading (Pty) Ltd)',
    );
    expect(entityIdOfSubject(subjects[1].id)).toBe('e1');
    expect(entityIdOfSubject('client-1')).toBe('client-1');
    // A linked person whose own record is not in the screened population is still screened here.
    expect(entityRescreenSubjects([entity('company', [linked])])).toHaveLength(2);
  });

  it('validates the details and each related person', () => {
    expect(validateEntityDetails(emptyEntityDetails('company'))).toEqual([
      'Enter the registered name.',
      'Choose the type of entity.',
    ]);
    expect(
      validateEntityDetails({
        ...emptyEntityDetails('trust'),
        name: 'T',
        entityType: 'Foreign trust',
        listed: true,
        regulated: true,
      }),
    ).toEqual(['Say which exchange it is listed on.', 'Say who regulates it.']);
    expect(validateRelatedPerson(emptyRelatedPerson('x'), 'company')).toEqual([
      'Enter the full name.',
      'Choose at least one role.',
    ]);
    expect(
      validateRelatedPerson(
        person({ roles: ['shareholder', 'founder'], pep: true, verified: true, percentage: 140 }),
        'company',
      ),
    ).toEqual([
      'A role does not apply to a company.',
      'The percentage must be between 0 and 100.',
      'Say what kind of politically exposed person this is.',
      'Say which document was seen.',
      'Give the date the document was seen.',
    ]);
    expect(validateRelatedPerson(holder(null), 'company')).toEqual([
      'Enter the percentage this shareholder or member holds.',
    ]);
    expect(isEntityKind('trust')).toBe(true);
    expect(isEntityKind('staff')).toBe(false);
    expect(roleLabel('acting', 'trust')).toBe('Acts on behalf of the trust');
  });
});

// ── Frameworks and report rules ──────────────────────────────────────────────

const config = defaultRmcpConfig();
const lowest = (framework: RmcpFramework, chosen: Record<string, string> = {}): RmcpAnswers =>
  Object.fromEntries(
    framework.factors
      .flatMap((f) => f.questions)
      .map((q) => {
        const label = chosen[q.id];
        const index = label ? q.answers.findIndex((a) => a.label.startsWith(label)) : 0;
        if (index < 0) throw new Error(`No answer “${label}” on ${q.id}`);
        return [q.id, index];
      }),
  );

describe.each(['company', 'trust'] as const)('the default %s framework', (kind) => {
  const framework = config.frameworks[kind];

  it('is live, valid, and banded like the individual one', () => {
    expect(framework.status).toBe('live');
    expect(validateRmcpConfig(config)).toEqual([]);
    expect(framework.factors.reduce((sum, f) => sum + f.weight, 0)).toBe(100);
    expect([framework.mediumFrom, framework.highFrom]).toEqual([15, 35]);
  });

  it('keeps an ordinary entity Low', () => {
    expect(scoreAnswers(framework, lowest(framework)).band).toBe('low');
  });

  it('has no wording left over from the individual framework', () => {
    const text = JSON.stringify(framework);
    expect(text).not.toContain('Salary or pension');
    expect(text).not.toContain('Spouse or employer');
    expect(text).not.toContain('occupation and age');
  });

  it('requires registration documents, ownership, each owner’s identity and screening by law', () => {
    const statutory = framework.requirements.filter((r) => r.statutory).map((r) => r.id);
    expect(statutory).toEqual(
      expect.arrayContaining([
        kind === 'company' ? 'reg' : 'deed',
        'bo',
        'boid',
        'auth',
        'tfs',
        'pep',
      ]),
    );
    const need = (id: string) => framework.requirements.find((r) => r.id === id);
    expect(need('sow')).toMatchObject({ low: 'none', high: 'required' });
    expect(need('approve')).toMatchObject({ medium: 'none', high: 'required' });
  });
});

describe('entity red flags', () => {
  const company = config.frameworks.company;
  const trust = config.frameworks.trust;

  it.each([
    ['nominee shareholders or bearer shares', { k3: 'Nominee shareholders' }],
    ['an opaque structure', { k3: 'The ownership structure is opaque' }],
    ['beneficial ownership that cannot be established', { k5: 'Beneficial ownership cannot' }],
    ['a foreign politically exposed owner', { k4: 'Foreign politically exposed' }],
    ['an unregistered entity', { k6: 'Not registered' }],
    ['unexplained cash', { q6: 'Cash deposits' }],
    ['a FATF high-risk country', { q4: 'A FATF high-risk' }],
  ])('rates a company with %s High', (_what, chosen) => {
    expect(scoreAnswers(company, lowest(company, chosen)).band).toBe('high');
  });

  it.each([
    ['a domestic politically exposed owner', { k4: 'Domestic politically exposed' }],
    ['an offshore layer', { k3: 'Through a foreign holding entity' }],
    ['a cash-intensive sector', { k2: 'Cash-intensive' }],
    ['a high-risk sector', { k2: 'High-risk' }],
    ['a dormant company', { k6: 'Dormant' }],
    ['several layers', { k3: 'Through several layers' }],
  ])('rates a company with %s at least Medium', (_what, chosen) => {
    expect(scoreAnswers(company, lowest(company, chosen)).band).not.toBe('low');
  });

  it.each([
    ['unidentified parties', { r3: 'A founder, trustee or beneficiary cannot' }],
    ['a foreign politically exposed party', { r4: 'Foreign politically exposed' }],
    ['no letters of authority', { r6: 'No, or it cannot' }],
  ])('rates a trust with %s High', (_what, chosen) => {
    expect(scoreAnswers(trust, lowest(trust, chosen)).band).toBe('high');
  });

  it.each([
    ['a foreign founder', { q13: 'The founder lives outside' }],
    ['a domestic politically exposed party', { r4: 'Domestic politically exposed' }],
    ['a foreign trust', { r1: 'Foreign trust' }],
  ])('rates a trust with %s at least Medium', (_what, chosen) => {
    expect(scoreAnswers(trust, lowest(trust, chosen)).band).not.toBe('low');
  });

  it('reads the politically exposed question as the declared category', () => {
    expect(scoreAnswers(company, lowest(company, { k4: 'Domestic' })).declaredPep).toContain(
      'Domestic politically exposed person',
    );
  });
});

const verified: Partial<RelatedPerson> = {
  verified: true,
  documentSeen: 'Smart ID card',
  verifiedOn: '2026-11-20',
  verifiedBy: 'Thandi',
};

const goodCompany = () =>
  entity('company', [
    holder(100, {
      fullName: 'Ayanda Zulu',
      roles: ['shareholder', 'director', 'acting'],
      ...verified,
    }),
  ]);

const report = (kind: EntityKind, patch: Partial<RiskReport> = {}): RiskReport => ({
  id: 'r1',
  number: 'RR-2026-0001',
  subjectId: 'e1',
  subjectKind: kind,
  subjectName: 'Acme Trading (Pty) Ltd',
  status: 'draft',
  step: 0,
  rmcpVersion: '1.0',
  answers: lowest(config.frameworks[kind]),
  prefilled: [],
  identity: emptyIdentity(),
  screening: {
    ranAt: '2026-11-20T10:00:00.000Z',
    ranBy: 'Thandi',
    lists: [
      {
        listId: 'un',
        name: 'UN',
        type: 'sanctions',
        versionDate: '2026-11-01',
        entries: 10,
        hits: 0,
      },
    ],
    hits: [],
  },
  adverseMedia: { ...emptyAdverseMedia(), status: 'skipped', skipReason: 'Low rating' },
  score: null,
  scoreBand: null,
  band: null,
  manualBand: '',
  note: '',
  createdBy: 'u1',
  createdByName: 'Thandi',
  createdAt: '2026-11-20T09:00:00.000Z',
  updatedAt: '2026-11-20T09:00:00.000Z',
  reason: 'New client',
  finalisedAt: '',
  finalisedBy: '',
  approvedAt: '',
  approvedBy: '',
  approvalNote: '',
  nextReviewOn: '',
  relationship: {
    purpose: 'Group risk cover',
    expectedPayments: 'Monthly debit order',
    expectedValue: 'Under R250 000',
    sourceOfFunds: 'Trading income',
    sourceOfWealth: '',
  },
  entity: {
    confirmed: true,
    documentType: 'CIPC registration certificate (CoR14.3)',
    documentSeenOn: '2026-11-20',
    notes: '',
    confirmedBy: 'Thandi',
    confirmedAt: '2026-11-20T09:30:00.000Z',
  },
  history: [],
  ...patch,
});

describe('finaliseBlockers for a company or trust', () => {
  const framework = config.frameworks.company;

  it('lets a complete company report through, without asking for one person’s identity', () => {
    expect(finaliseBlockers(report('company'), framework, goodCompany())).toEqual([]);
  });

  it('names step 2 by what it is for an entity', () => {
    expect(reportSteps('company')[1]).toBe('Entity and people behind it');
    expect(reportSteps('individual')[1]).toBe('Identity');
    const blockers = finaliseBlockers(
      report('company', { relationship: undefined }),
      framework,
      goodCompany(),
    );
    expect(blockers[0]).toBe(
      'The purpose of the relationship is not recorded. Add it on step 2 (Entity and people behind it).',
    );
  });

  it('blocks when the entity record is gone', () => {
    expect(finaliseBlockers(report('company'), framework, null)[0]).toContain('could not be found');
  });

  it('blocks until the details are confirmed against the registration document', () => {
    const blockers = finaliseBlockers(
      report('company', { entity: undefined }),
      framework,
      goodCompany(),
    );
    expect(blockers).toHaveLength(1);
    expect(blockers[0]).toContain('have not been confirmed against the registration document');
  });

  it('blocks when no beneficial owner or senior managing official is recorded', () => {
    const blockers = finaliseBlockers(
      report('company'),
      framework,
      entity('company', [person({ roles: ['director', 'acting'], ...verified })]),
    );
    expect(blockers).toHaveLength(1);
    expect(blockers[0]).toContain('No beneficial owner is identified');
  });

  it('accepts the senior managing official as the last step of the cascade', () => {
    expect(
      finaliseBlockers(
        report('company'),
        framework,
        entity('company', [person({ roles: ['senior-official', 'acting'], ...verified })]),
      ),
    ).toEqual([]);
  });

  it('blocks on a beneficial owner whose identity is neither verified nor explained', () => {
    const acting = person({ roles: ['acting'], ...verified });
    const open = holder(100, { fullName: 'Bongi Khumalo' });
    expect(
      finaliseBlockers(report('company'), framework, entity('company', [open, acting])),
    ).toEqual([
      'The identity of beneficial owner Bongi Khumalo is neither verified nor explained. Verify each one, or record the reason, on step 2 (Entity and people behind it).',
    ]);
    expect(
      finaliseBlockers(
        report('company'),
        framework,
        entity('company', [
          { ...open, notVerifiedReason: 'Lives abroad; certified copy requested' },
          acting,
        ]),
      ),
    ).toEqual([]);
  });

  it('blocks when nobody acts on behalf, or their identity is open', () => {
    const owner = holder(100, verified);
    expect(finaliseBlockers(report('company'), framework, entity('company', [owner]))[0]).toContain(
      'Nobody is recorded as acting on behalf of the company',
    );
    expect(
      finaliseBlockers(
        report('company'),
        framework,
        entity('company', [owner, person({ roles: ['acting'] })]),
      )[0],
    ).toContain('person acting on behalf of the company is neither verified nor explained');
  });

  it('blocks when the record names a politically exposed person and the answer says none', () => {
    const exposed = entity('company', [
      holder(100, {
        roles: ['shareholder', 'acting'],
        pep: true,
        pepCategory: 'Domestic politically exposed person',
        ...verified,
      }),
    ]);
    const blockers = finaliseBlockers(report('company'), framework, exposed);
    expect(blockers.some((b) => b.includes('recorded as politically exposed'))).toBe(true);
    // Source of wealth is asked as soon as someone behind it is exposed.
    expect(blockers.some((b) => b.includes('source of wealth'))).toBe(true);

    const answered = report('company', {
      answers: lowest(framework, { k4: 'Domestic' }),
      relationship: {
        purpose: 'p',
        expectedPayments: '',
        expectedValue: '',
        sourceOfFunds: 's',
        sourceOfWealth: 'Sale of a business in 2019',
      },
    });
    expect(finaliseBlockers(answered, framework, exposed)).toEqual([]);
    expect(pepCategoryOf(answered, framework, exposed)).toContain('Domestic politically exposed');
    expect(pepCategoryOf(answered, framework, exposed)).toContain('Person');
  });

  it('applies the same rules to a trust', () => {
    const trustFramework = config.frameworks.trust;
    const trust = entity('trust', [
      person({ roles: ['founder', 'trustee', 'acting'], ...verified }),
      person({ roles: ['beneficiary'], notVerifiedReason: 'A minor: birth certificate on file' }),
    ]);
    expect(finaliseBlockers(report('trust'), trustFramework, trust)).toEqual([]);
    expect(
      finaliseBlockers(
        report('trust'),
        trustFramework,
        entity('trust', [person({ roles: ['acting'], ...verified })]),
      )[0],
    ).toContain('No beneficial owner is identified for the trust');
  });

  it('still asks one person for their identity', () => {
    const individual = config.frameworks.individual;
    const blockers = finaliseBlockers(
      { ...report('company'), subjectKind: 'individual', answers: lowest(individual) },
      individual,
    );
    expect(blockers).toContain('Identity has not been verified.');
  });
});

describe('what a finished entity report proves', () => {
  it('marks registration, ownership and owner identity from the frozen record', () => {
    const framework = config.frameworks.company;
    const frozen = goodCompany();
    const finished = report('company', {
      status: 'finalised',
      band: 'low',
      score: 4,
      finalisedAt: '2026-11-21T08:00:00.000Z',
      finalisedBy: 'Thandi',
      snapshot: {
        takenAt: '2026-11-21T08:00:00.000Z',
        rmcpVersion: '1.0',
        retentionYears: 5,
        relationship: report('company').relationship!,
        closeMonitoring: false,
        requirements: [],
        entity: frozen,
      },
    });
    const rows = requirementRows(framework, 'low', null, finished);
    const status = (id: string) => rows.find((r) => r.id === id);
    expect(status('reg')).toMatchObject({ status: 'done' });
    expect(status('reg')?.evidence).toContain('CIPC registration certificate');
    expect(status('bo')?.evidence).toContain('1 beneficial owner identified');
    expect(status('boid')).toMatchObject({ status: 'done' });
    expect(status('tfs')).toMatchObject({ status: 'done' });
    expect(status('auth')).toMatchObject({ status: 'todo' });

    const unverified = {
      ...finished,
      snapshot: {
        ...finished.snapshot!,
        entity: entity('company', [holder(100, { notVerifiedReason: 'Abroad' })]),
      },
    };
    expect(
      requirementRows(framework, 'low', null, unverified).find((r) => r.id === 'boid'),
    ).toMatchObject({
      status: 'todo',
    });
  });
});

describe('screening covers the people behind the entity as they stand', () => {
  it('is satisfied by a run over the same people', () => {
    const company = entity('company', [
      person({ fullName: 'Jane Doe', idNumber: '8001015009087' }),
    ]);
    const screened = entityScreeningSubjects(company).map((s) => s.party);
    expect(unscreenedParties(company, screened)).toEqual([]);
  });

  it('names someone added after the run', () => {
    const jane = person({ fullName: 'Jane Doe' });
    const before = entity('company', [jane]);
    const screened = entityScreeningSubjects(before).map((s) => s.party);
    const after = entity('company', [jane, person({ fullName: 'New Director' })]);
    expect(unscreenedParties(after, screened).map((p) => p.name)).toEqual(['New Director']);
  });

  it('notices a changed name, identity number or trading name', () => {
    const jane = person({ fullName: 'Jane Doe', idNumber: '8001015009087' });
    const before = entity('company', [jane]);
    const screened = entityScreeningSubjects(before).map((s) => s.party);
    expect(
      unscreenedParties(entity('company', [{ ...jane, fullName: 'Jane Smith' }]), screened),
    ).toHaveLength(1);
    expect(
      unscreenedParties(entity('company', [{ ...jane, idNumber: '9001015009086' }]), screened),
    ).toHaveLength(1);
    expect(
      unscreenedParties(entity('company', [jane], { tradingName: 'Acme Stores' }), screened),
    ).toHaveLength(1);
  });

  it('accepts a run recorded before the details were kept, by name', () => {
    const jane = person({ fullName: 'Jane Doe' });
    const company = entity('company', [jane]);
    const old = entityScreeningSubjects(company).map(({ party }) => ({
      personId: party.personId,
      name: party.name,
      role: party.role,
    }));
    expect(unscreenedParties(company, old)).toEqual([]);
  });
});
