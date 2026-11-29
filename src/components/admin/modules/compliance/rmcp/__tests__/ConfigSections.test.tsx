import { useState, type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { RiskReport, RmcpConfig } from '../../../../../../shared/compliance';
import { complianceApi } from '../../api';
import { BusinessRiskSection } from '../config/BusinessRiskSection';
import { FactorsSection } from '../config/FactorsSection';
import { OverridesSection } from '../config/OverridesSection';
import { ProgrammeSection } from '../config/ProgrammeSection';
import { RatingsSection } from '../config/RatingsSection';
import { ReportingSection } from '../config/ReportingSection';
import { RequirementsSection } from '../config/RequirementsSection';
import { RolesSection } from '../config/RolesSection';
import { TestSection } from '../config/TestSection';
import { VersionsSection } from '../config/VersionsSection';
import type { SectionProps } from '../config/configParts';
import { bandRange, move, newId, wholeNumber } from '../config/configHelpers';
import {
  button,
  click,
  draftConfig,
  liveConfig,
  renderScreen,
  type,
  VERSIONS,
} from './ConfigHarness';

vi.mock('../../api', async (original) => {
  const actual = await original<typeof import('../../api')>();
  return { ...actual, complianceApi: { reports: vi.fn() } };
});

const api = vi.mocked(complianceApi);

/** The configuration as the section last left it. */
let current: RmcpConfig;

function Host({
  initial,
  readOnly,
  children,
}: {
  initial: RmcpConfig;
  readOnly: boolean;
  children: (props: SectionProps) => ReactElement;
}) {
  const [config, setConfig] = useState(initial);
  current = config;
  return children({
    config,
    readOnly,
    edit: (change) =>
      setConfig((c) => {
        const next = structuredClone(c);
        change(next);
        return next;
      }),
  });
}

function host(
  children: (props: SectionProps) => ReactElement,
  { initial = draftConfig(), readOnly = false } = {},
) {
  return renderScreen(
    <Host initial={initial} readOnly={readOnly}>
      {children}
    </Host>,
  );
}

const individual = () => current.frameworks.individual;
const dialog = () => screen.getByRole('dialog');
const inDialog = (name: string | RegExp) => within(dialog()).getByRole('button', { name });

beforeEach(() => {
  vi.clearAllMocks();
  api.reports.mockResolvedValue([]);
});

describe('configHelpers', () => {
  it('clamps and rounds whole numbers', () => {
    expect(wholeNumber(undefined, 1, 10)).toBe(1);
    expect(wholeNumber(Number.NaN, 1, 10)).toBe(1);
    expect(wholeNumber(4.6, 1, 10)).toBe(5);
    expect(wholeNumber(99, 1, 10)).toBe(10);
    expect(wholeNumber(-3, 1, 10)).toBe(1);
  });

  it('moves an item one place and leaves the ends alone', () => {
    const items = ['a', 'b', 'c'];
    expect(move(items, 0, 1)).toEqual(['b', 'a', 'c']);
    expect(move(items, 2, -1)).toEqual(['a', 'c', 'b']);
    expect(move(items, 0, -1)).toBe(items);
    expect(move(items, 2, 1)).toBe(items);
  });

  it('makes ids that do not repeat and names the score range of a band', () => {
    expect(newId('f')).not.toBe(newId('f'));
    expect(newId('q').startsWith('q-')).toBe(true);
    const fw = draftConfig().frameworks.individual;
    expect(bandRange(fw, 'low')).toBe('0–14');
    expect(bandRange(fw, 'medium')).toBe('15–34');
    expect(bandRange(fw, 'high')).toBe('35–100');
  });
});

describe('ProgrammeSection', () => {
  it('lists what s42 requires, jumps to a section and opens the document', () => {
    const onJump = vi.fn();
    const config = liveConfig();
    renderScreen(<ProgrammeSection config={config} live={config} onJump={onJump} />);
    expect(screen.getByText('Version 1.0 live')).toBeTruthy();
    expect(screen.getByText('11 of 11 covered')).toBeTruthy();
    expect(screen.getByText('1 Oct 2027')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Set up in Versions and approval/ }));
    expect(onJump).toHaveBeenCalledWith({ section: 'versions' });
    fireEvent.click(screen.getByRole('button', { name: /Set up in Screening lists/ }));
    expect(onJump).toHaveBeenCalledWith({ view: 'lists' });

    click('View the document');
    expect(within(dialog()).getByText('How we rate individual clients')).toBeTruthy();
    expect(
      within(dialog()).getByText('Foreign politically exposed person (always High)'),
    ).toBeTruthy();
    fireEvent.click(within(dialog()).getAllByRole('button', { name: 'Close' })[0]);
  });

  it('says so when nothing has been approved', () => {
    renderScreen(<ProgrammeSection config={draftConfig()} live={null} onJump={vi.fn()} />);
    expect(screen.getByText('Never approved')).toBeTruthy();
    expect(screen.getByText('None yet')).toBeTruthy();
    expect(screen.getByText('Not approved yet')).toBeTruthy();
  });
});

describe('BusinessRiskSection', () => {
  it('adds, edits and deletes a risk area', async () => {
    host((p) => <BusinessRiskSection {...p} />);
    expect(screen.getByText('Products and services')).toBeTruthy();

    click('Add area');
    fireEvent.click(inDialog('Save'));
    expect((await within(dialog()).findByRole('alert')).textContent).toBe('Give the area a name.');
    type(within(dialog()).getByLabelText('Area'), ' Staff ');
    type(within(dialog()).getByLabelText('What we see'), 'Two people handle payments');
    type(within(dialog()).getByLabelText('Controls'), 'Dual sign-off');
    fireEvent.change(within(dialog()).getByLabelText('Risk before controls'), {
      target: { value: 'high' },
    });
    fireEvent.change(within(dialog()).getByLabelText('Risk after controls'), {
      target: { value: 'medium' },
    });
    fireEvent.click(inDialog('Save'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const added = current.businessRisk.at(-1);
    expect(added).toMatchObject({
      area: 'Staff',
      observation: 'Two people handle payments',
      inherent: 'high',
      residual: 'medium',
      controls: 'Dual sign-off',
    });

    click('Edit Clients');
    type(within(dialog()).getByLabelText('Area'), 'Our clients');
    fireEvent.click(inDialog('Save'));
    await waitFor(() => expect(current.businessRisk[0].area).toBe('Our clients'));

    click('Edit Our clients');
    fireEvent.click(inDialog('Delete area'));
    await waitFor(() => expect(current.businessRisk.some((r) => r.id === 'b1')).toBe(false));
  });

  it('shows an empty state, and no actions when read-only', () => {
    const initial = draftConfig({ businessRisk: [] });
    host((p) => <BusinessRiskSection {...p} />, { initial, readOnly: true });
    expect(screen.getByText('No risk areas yet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add area' })).toBeNull();
  });
});

describe('FactorsSection', () => {
  const section = (p: SectionProps) => <FactorsSection {...p} kind="individual" />;

  it('warns when the weights do not add up to 100', () => {
    host(section);
    expect(screen.getByText('100%')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    type(screen.getByLabelText('Weight of Client profile, percent'), '30');
    expect(individual().factors[0].weight).toBe(30);
    expect(screen.getByRole('alert').textContent).toContain('110%');
    expect(screen.getByRole('alert').textContent).toContain('must add up to 100%');
  });

  it('shows questions with answers, points, the always High mark and the source', () => {
    host(section);
    expect(screen.getByText('Is the client a politically exposed person?')).toBeTruthy();
    expect(screen.getAllByText('Always High').length).toBeTruthy();
    expect(
      screen.getByText('Filled in from: Client’s declaration: politically exposed'),
    ).toBeTruthy();
    type(screen.getByLabelText('Points for Self-employed professional'), '3');
    expect(individual().factors[0].questions[0].answers[1].points).toBe(3);
    type(screen.getByLabelText('Points for Self-employed professional'), '50');
    expect(individual().factors[0].questions[0].answers[1].points).toBe(10);
  });

  it('opens and closes a factor', () => {
    host(section);
    const head = screen.getByRole('button', { name: /^Geography/ });
    expect(head.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(head);
    expect(screen.getByText('Where is the client tax resident?')).toBeTruthy();
    expect(screen.queryByText('Is the client a politically exposed person?')).toBeNull();
    fireEvent.click(head);
    expect(screen.queryByText('Where is the client tax resident?')).toBeNull();
  });

  it('adds a factor, renames it, reorders and deletes it', async () => {
    host(section);
    click('Add risk factor');
    fireEvent.click(inDialog('Save'));
    expect((await within(dialog()).findByRole('alert')).textContent).toBe(
      'Give the factor a name.',
    );
    type(within(dialog()).getByLabelText('Name'), 'Relationship history');
    type(within(dialog()).getByLabelText('What it measures'), 'How long we have known them');
    type(within(dialog()).getByLabelText('Weight (%)'), '5');
    fireEvent.click(inDialog('Save'));
    await waitFor(() => expect(individual().factors).toHaveLength(7));
    expect(individual().factors[6]).toMatchObject({ name: 'Relationship history', weight: 5 });
    // The new factor opens, and says it has no questions.
    expect(screen.getByText(/This factor has no questions yet/)).toBeTruthy();

    click('Rename factor');
    expect(within(dialog()).queryByLabelText('Weight (%)')).toBeNull();
    type(within(dialog()).getByLabelText('Name'), 'History');
    fireEvent.click(inDialog('Save'));
    await waitFor(() => expect(individual().factors[6].name).toBe('History'));

    click('Move History up');
    expect(individual().factors[5].name).toBe('History');
    expect(button('Move Client profile up')).toHaveProperty('disabled', true);

    click('Delete factor');
    const confirm = await screen.findByRole('alertdialog');
    expect(within(confirm).getByText(/removes its 0 questions from new reports/)).toBeTruthy();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete factor' }));
    await waitFor(() => expect(individual().factors).toHaveLength(6));
    expect(individual().factors.some((f) => f.name === 'History')).toBe(false);
  });

  it('keeps the factor when the delete is cancelled', async () => {
    host(section);
    click('Delete factor');
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }),
    );
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(individual().factors).toHaveLength(6);
  });

  it('adds a question with answers, points, always High and a source', async () => {
    host(section);
    click('Add question');
    expect(within(dialog()).getByRole('heading', { name: 'Add question' })).toBeTruthy();
    expect(within(dialog()).queryByRole('button', { name: 'Delete question' })).toBeNull();
    fireEvent.click(inDialog('Save question'));
    expect((await within(dialog()).findByRole('alert')).textContent).toBe(
      'Fill in the question and every answer.',
    );

    type(within(dialog()).getByLabelText('Question'), 'Has the client been declined elsewhere?');
    fireEvent.change(within(dialog()).getByLabelText('Where the answer comes from'), {
      target: { value: 'declaration-funds' },
    });
    type(within(dialog()).getByLabelText('Answer 1'), 'No');
    type(within(dialog()).getByLabelText('Answer 2'), 'Yes');
    type(within(dialog()).getByLabelText('Points for answer 2'), '99');
    expect(inDialog('Remove answer 1')).toHaveProperty('disabled', true);
    fireEvent.click(inDialog('Add answer'));
    type(within(dialog()).getByLabelText('Answer 3'), 'Refused to say');
    fireEvent.click(within(dialog()).getByRole('checkbox', { name: 'Answer 3 always rates High' }));
    fireEvent.click(inDialog('Move answer 3 up'));
    fireEvent.click(inDialog('Remove answer 1'));
    fireEvent.click(inDialog('Save question'));

    await waitFor(() => expect(individual().factors[0].questions).toHaveLength(4));
    expect(individual().factors[0].questions[3]).toMatchObject({
      text: 'Has the client been declined elsewhere?',
      source: 'declaration-funds',
      answers: [
        { label: 'Refused to say', points: 0, alwaysHigh: true },
        { label: 'Yes', points: 10 },
      ],
    });
  });

  it('edits, reorders and deletes a question', async () => {
    host(section);
    const q1 = individual().factors[0].questions[0].text;
    click(`Edit question: ${q1}`);
    type(within(dialog()).getByLabelText('Question'), 'What does the client do for a living?');
    fireEvent.change(within(dialog()).getByLabelText('Where the answer comes from'), {
      target: { value: '' },
    });
    fireEvent.click(inDialog('Save question'));
    await waitFor(() =>
      expect(individual().factors[0].questions[0].text).toBe(
        'What does the client do for a living?',
      ),
    );
    expect(individual().factors[0].questions[0].source).toBeUndefined();

    click('Move question 1 down');
    expect(individual().factors[0].questions[1].id).toBe('q1');

    click('Edit question: What does the client do for a living?');
    fireEvent.click(inDialog('Delete question'));
    await waitFor(() => expect(individual().factors[0].questions).toHaveLength(2));
    expect(individual().factors[0].questions.some((q) => q.id === 'q1')).toBe(false);
  });

  it('is read-only without a working copy, and says when there are no factors', () => {
    const initial = draftConfig();
    initial.frameworks.individual.factors = [];
    const view = host(section, { initial, readOnly: true });
    expect(screen.getByText('No risk factors yet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add risk factor' })).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('0%');
    view.unmount();

    host(section, { readOnly: true });
    expect(screen.getByLabelText('Weight of Client profile, percent')).toHaveProperty(
      'disabled',
      true,
    );
    expect(screen.queryByRole('button', { name: 'Add question' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Edit question/ })).toBeNull();
  });
});

describe('RatingsSection', () => {
  const section = (p: SectionProps) => <RatingsSection {...p} kind="individual" />;

  it('shows the scale and each band, and changes thresholds and band rules', () => {
    host(section);
    expect(
      screen.getByRole('img', { name: 'Low from 0, Medium from 15, High from 35' }),
    ).toBeTruthy();
    expect(screen.getByText('Score 15–34')).toBeTruthy();

    type(screen.getByLabelText('Medium starts at a score of'), '35');
    type(screen.getByLabelText('High starts at a score of'), '60');
    expect(individual()).toMatchObject({ mediumFrom: 35, highFrom: 60 });
    expect(screen.getByText('Score 35–59')).toBeTruthy();

    type(screen.getAllByLabelText('Due diligence level')[2], 'Enhanced');
    type(screen.getAllByLabelText('Review every (months)')[2], '6');
    type(screen.getAllByLabelText('Signed off by')[2], 'Compliance officer');
    type(screen.getAllByLabelText('Shown on the report')[2], 'Everything, every time.');
    expect(individual().bandRules.high).toEqual({
      dueDiligence: 'Enhanced',
      reviewMonths: 6,
      approver: 'Compliance officer',
      note: 'Everything, every time.',
    });
  });

  it('says when Medium does not start below High, and disables fields when read-only', () => {
    const initial = draftConfig();
    initial.frameworks.individual.mediumFrom = 70;
    host(section, { initial, readOnly: true });
    expect(screen.getByRole('alert').textContent).toBe('Medium must start above 0 and below High.');
    expect(screen.getByLabelText('High starts at a score of')).toHaveProperty('disabled', true);
    expect(screen.getAllByLabelText('Signed off by')[0]).toHaveProperty('disabled', true);
  });
});

describe('RequirementsSection', () => {
  const section = (p: SectionProps) => <RequirementsSection {...p} kind="individual" />;

  it('locks what the Act requires and lets the rest be changed or removed', () => {
    host(section);
    const statutory = screen.getByLabelText('Low: Sanctions screening');
    expect(statutory).toHaveProperty('disabled', true);
    expect(statutory).toHaveProperty('value', 'required');
    expect(screen.queryByRole('button', { name: 'Remove Sanctions screening' })).toBeNull();
    expect(screen.getAllByText('Set by the Act')).toHaveLength(5);

    fireEvent.change(screen.getByLabelText('Low: Adverse media check'), {
      target: { value: 'optional' },
    });
    expect(individual().requirements.find((r) => r.id === 'media')?.low).toBe('optional');

    click('Remove Adverse media check');
    expect(individual().requirements.some((r) => r.id === 'media')).toBe(false);
  });

  it('adds a requirement of the firm’s own', async () => {
    host(section);
    click('Add requirement');
    fireEvent.click(inDialog('Add requirement'));
    expect((await within(dialog()).findByRole('alert')).textContent).toBe(
      'Describe the requirement.',
    );
    type(within(dialog()).getByLabelText('Requirement'), 'Bank statement for 3 months');
    type(within(dialog()).getByLabelText('Basis'), ' ');
    fireEvent.click(inDialog('Add requirement'));
    await waitFor(() => expect(individual().requirements).toHaveLength(14));
    expect(individual().requirements[13]).toMatchObject({
      name: 'Bank statement for 3 months',
      basis: 'RMCP',
      low: 'none',
      medium: 'optional',
      high: 'required',
    });
  });

  it('shows an empty state and nothing to change when read-only', () => {
    const initial = draftConfig();
    initial.frameworks.individual.requirements = [];
    const view = host(section, { initial, readOnly: true });
    expect(screen.getByText('No requirements yet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add requirement' })).toBeNull();
    view.unmount();

    host(section, { readOnly: true });
    expect(screen.getByLabelText('Low: Adverse media check')).toHaveProperty('disabled', true);
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
  });
});

describe('OverridesSection', () => {
  const section = (p: SectionProps) => <OverridesSection {...p} kind="individual" />;

  it('lets a rule from the Act be reworded but not removed', async () => {
    host(section);
    click('Edit rule: Confirmed sanctions match');
    expect(within(dialog()).getByText(/This rule comes from the Act/)).toBeTruthy();
    expect(within(dialog()).queryByRole('button', { name: 'Delete rule' })).toBeNull();
    expect(within(dialog()).getByLabelText('Basis')).toHaveProperty('disabled', true);
    type(within(dialog()).getByLabelText('What happens'), 'Everything stops.');
    fireEvent.click(inDialog('Save rule'));
    await waitFor(() =>
      expect(individual().overrides.find((o) => o.id === 'o2')?.outcome).toBe('Everything stops.'),
    );
    expect(individual().overrides.find((o) => o.id === 'o2')?.locked).toBe(true);
  });

  it('adds a rule and deletes one of the firm’s own', async () => {
    host(section);
    click('Add rule');
    fireEvent.click(inDialog('Save rule'));
    expect((await within(dialog()).findByRole('alert')).textContent).toBe(
      'Fill in both the condition and what happens.',
    );
    type(within(dialog()).getByLabelText('When this is true'), 'Client refuses to explain funds');
    type(within(dialog()).getByLabelText('What happens'), 'Rated High.');
    type(within(dialog()).getByLabelText('Basis'), '');
    fireEvent.click(inDialog('Save rule'));
    await waitFor(() => expect(individual().overrides).toHaveLength(11));
    expect(individual().overrides[10]).toMatchObject({
      when: 'Client refuses to explain funds',
      outcome: 'Rated High.',
      basis: 'RMCP',
    });

    click('Edit rule: FATF high-risk country');
    fireEvent.click(inDialog('Delete rule'));
    await waitFor(() => expect(individual().overrides.some((o) => o.id === 'o3')).toBe(false));
  });

  it('sets whether advisers may raise a rating, honestly labelled', () => {
    host(section);
    expect(screen.getByText('Recorded in the RMCP; not automatic yet')).toBeTruthy();
    const raise = screen.getByRole('switch', {
      name: 'Advisers may raise a rating, with a written reason',
    });
    const before = current.settings.advisersMayRaise;
    fireEvent.click(raise);
    expect(current.settings.advisersMayRaise).toBe(!before);
    expect(
      screen.getByRole('switch', { name: 'Only a person who may approve can lower a rating' }),
    ).toHaveProperty('disabled', true);
  });

  it('shows an empty state and no actions when read-only', () => {
    const initial = draftConfig();
    initial.frameworks.individual.overrides = [];
    host(section, { initial, readOnly: true });
    expect(screen.getByText('No override rules')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add rule' })).toBeNull();
  });
});

describe('TestSection', () => {
  const score = () => screen.getByTestId('test-score').textContent;

  it('scores answers against the settings on screen and shows what the rating requires', () => {
    renderScreen(<TestSection config={draftConfig()} kind="individual" />);
    expect(score()).toBe('0');
    expect(screen.getByText('0 of 13 answered')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Simplified due diligence' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Clear answers' })).toBeNull();

    // The highest answer in a factor weighted 10 gives all 10.
    fireEvent.change(screen.getByLabelText('How was the client onboarded?'), {
      target: { value: '3' },
    });
    expect(score()).toBe('10');
    expect(screen.getByText('1 of 13 answered')).toBeTruthy();

    // An "always High" answer rates High whatever the total.
    fireEvent.change(screen.getByLabelText('Is the client a politically exposed person?'), {
      target: { value: '4' },
    });
    expect(screen.getByText('Rated High whatever the score:')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Enhanced due diligence' })).toBeTruthy();
    expect(screen.getByText('Source of wealth evidence')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('How was the client onboarded?'), {
      target: { value: '' },
    });
    expect(screen.getByText('1 of 13 answered')).toBeTruthy();

    click('Clear answers');
    expect(score()).toBe('0');
    expect(screen.queryByText('Rated High whatever the score:')).toBeNull();
  });

  it('starts from a finalised report of the same account type', async () => {
    const report = {
      id: 'r1',
      number: 'RR-2026-0001',
      subjectName: 'Thandi Nkosi',
      subjectKind: 'individual',
      status: 'finalised',
      answers: { q11: 3, q12: 3 },
    } as unknown as RiskReport;
    const other = { ...report, id: 'r2', subjectKind: 'staff' } as RiskReport;
    api.reports.mockResolvedValue([report, other]);
    renderScreen(<TestSection config={draftConfig()} kind="individual" />);
    const from = await screen.findByLabelText('Start from a finalised report');
    expect(within(from).getAllByRole('option')).toHaveLength(2);
    fireEvent.change(from, { target: { value: 'r1' } });
    expect(score()).toBe('25');
    expect(screen.getByText('2 of 13 answered')).toBeTruthy();
    fireEvent.change(from, { target: { value: '' } });
    expect(score()).toBe('0');
  });

  it('says when there is nothing to answer or nothing is required', () => {
    const config = draftConfig();
    config.frameworks.company.factors = [];
    config.frameworks.company.requirements = [];
    config.frameworks.company.bandRules.low = {
      dueDiligence: '',
      reviewMonths: 12,
      approver: '',
      note: '',
    };
    renderScreen(<TestSection config={config} kind="company" />);
    expect(screen.getByText(/There are no questions to answer yet/)).toBeTruthy();
    expect(screen.getByText('Nothing is required.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Due diligence' })).toBeTruthy();
    expect(screen.getByText(/Nobody set signs off/)).toBeTruthy();
  });
});

describe('ReportingSection', () => {
  it('shows the deadlines set by law and edits the screening and record settings', () => {
    const initial = draftConfig();
    initial.settings.complianceOfficer = 'Nomsa Dlamini';
    initial.settings.deputy = 'Sam Staff';
    host((p) => <ReportingSection {...p} />, { initial });
    expect(screen.getByText('15 business days')).toBeTruthy();
    expect(screen.getByText('FICA s28A')).toBeTruthy();
    expect(screen.getByText('Nomsa Dlamini')).toBeTruthy();
    expect(screen.getByText('Sam Staff')).toBeTruthy();

    type(screen.getByLabelText(/Flag a name as a possible match/), '90');
    type(screen.getByLabelText(/Warn when a list has not been replaced/), '30');
    type(screen.getByLabelText('Keep client records for (years)'), '7');
    const dob = screen.getByRole('switch', { name: 'Use date of birth to rank namesakes' });
    const before = current.settings.useDateOfBirth;
    fireEvent.click(dob);
    expect(current.settings).toMatchObject({
      matchThreshold: 90,
      listStaleDays: 30,
      retentionYears: 7,
      useDateOfBirth: !before,
    });
    // Clamped to what the law and the server allow.
    type(screen.getByLabelText('Keep client records for (years)'), '2');
    expect(current.settings.retentionYears).toBe(5);
    expect(screen.getByRole('switch', { name: 'Stop the report for that person' })).toHaveProperty(
      'disabled',
      true,
    );
  });

  it('flags a retention period under 5 years and is read-only without permission', () => {
    const initial = draftConfig();
    initial.settings.retentionYears = 3;
    initial.settings.complianceOfficer = '';
    initial.settings.deputy = '';
    host((p) => <ReportingSection {...p} />, { initial, readOnly: true });
    expect(screen.getByRole('alert').textContent).toBe(
      'Records must be kept for at least 5 years.',
    );
    expect(screen.getByText('nobody yet')).toBeTruthy();
    expect(screen.getByLabelText('Keep client records for (years)')).toHaveProperty(
      'disabled',
      true,
    );
  });
});

describe('RolesSection', () => {
  it('sets who is responsible and how often staff are trained and screened', () => {
    const onOpenRegister = vi.fn();
    const view = host((p) => (
      <RolesSection {...p} staffNames={['Sam Staff']} onOpenRegister={onOpenRegister} />
    ));
    expect(view.container.querySelector('datalist option')?.getAttribute('value')).toBe(
      'Sam Staff',
    );
    type(screen.getByLabelText('Compliance officer'), 'Nomsa Dlamini');
    type(screen.getByLabelText('Stands in when they are away'), 'Sam Staff');
    type(screen.getByLabelText(/^Approves the RMCP/), 'Shawn Francisco');
    type(screen.getByLabelText('Refresher for all staff every (months)'), '6');
    type(screen.getByLabelText('Screen existing staff every (months)'), '0');
    expect(current.settings).toMatchObject({
      complianceOfficer: 'Nomsa Dlamini',
      deputy: 'Sam Staff',
      approver: 'Shawn Francisco',
      trainingMonths: 6,
      staffScreeningMonths: 1,
    });
    click('Open the staff screening register');
    expect(onOpenRegister).toHaveBeenCalledWith('staff-screening');
  });
});

describe('VersionsSection', () => {
  const props = {
    draft: null,
    live: liveConfig(),
    dirty: false,
    problems: [],
    versions: VERSIONS,
    canApprove: true,
    canDiscard: true,
    onApprove: vi.fn(),
    onDiscard: vi.fn(),
    onView: vi.fn(),
  };

  it('lists every approved version and opens one', () => {
    renderScreen(<VersionsSection {...props} />);
    expect(screen.getByText('Approved 1 Oct 2026 by Shawn Francisco')).toBeTruthy();
    expect(screen.getByText('Replaced')).toBeTruthy();
    expect(screen.queryByText(/^Draft version/)).toBeNull();
    click('View version 1.0');
    expect(props.onView).toHaveBeenCalledWith('1.0');
  });

  it('shows the draft, what happens on approval, and the actions', () => {
    renderScreen(<VersionsSection {...props} draft={draftConfig()} />);
    expect(screen.getByText(/^Saved 20 Nov 2026/)).toBeTruthy();
    expect(screen.getByText('On approval, new reports use version 1.1.')).toBeTruthy();
    click('Approve and make live');
    expect(props.onApprove).toHaveBeenCalled();
    click('Delete draft');
    expect(props.onDiscard).toHaveBeenCalled();
  });

  it('blocks approval while there are unsaved changes or one problem', () => {
    renderScreen(
      <VersionsSection
        {...props}
        live={null}
        versions={[]}
        canDiscard={false}
        dirty
        draft={draftConfig({ updatedAt: '' })}
        problems={['Records must be kept for at least 5 years (FICA s23).']}
      />,
    );
    expect(screen.getByText(/You have unsaved changes/)).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Fix this before');
    expect(screen.getByText('On approval, risk reports can start.')).toBeTruthy();
    expect(button('Approve and make live')).toHaveProperty('disabled', true);
    expect(screen.queryByRole('button', { name: 'Delete draft' })).toBeNull();
    expect(screen.getByText('No approved versions yet')).toBeTruthy();
  });

  it('says a draft with no save time is not in use', () => {
    renderScreen(<VersionsSection {...props} draft={draftConfig({ updatedAt: '' })} />);
    expect(screen.getByText('Not in use until it is approved.')).toBeTruthy();
  });
});
