import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { BreadcrumbContext } from '../../../layout/page/breadcrumbContext';

vi.mock('../components/OverviewTab', () => ({
  OverviewTab: ({ onNavigate }: { onNavigate: (t: string) => void }) => (
    <div>
      <p>overview-content</p>
      <button type="button" onClick={() => onNavigate('leads')}>
        go-to-leads
      </button>
    </div>
  ),
}));
vi.mock('../components/KnowledgeBase', () => ({ KnowledgeBase: () => <p>knowledge-content</p> }));
vi.mock('../components/PromptStudio', () => ({ PromptStudio: () => <p>prompts-content</p> }));
vi.mock('../components/FeedbackReview', () => ({ FeedbackReview: () => <p>feedback-content</p> }));
vi.mock('../components/HandoffQueue', () => ({ HandoffQueue: () => <p>leads-content</p> }));
vi.mock('../components/HeldWills', () => ({
  HeldWills: ({
    openId,
    onOpen,
  }: {
    openId: string | null;
    onOpen: (id: string | null) => void;
  }) => (
    <div>
      <p>{openId ? `held-will-${openId}` : 'wills-content'}</p>
      <button type="button" onClick={() => onOpen(openId ? null : 'w1')}>
        {openId ? 'close-will' : 'open-will'}
      </button>
    </div>
  ),
}));
vi.mock('../hooks', () => ({
  useHandoffs: () => ({ data: [{ id: 'h1' }, { id: 'h2' }] }),
  useHeldWills: () => ({ data: [{ id: 'w1' }, { id: 'w2' }, { id: 'w3' }] }),
}));

import { AIManagementModule } from '../AIManagementModule';

function Search() {
  return <output data-testid="search">{useLocation().search}</output>;
}

function renderModule(entry = '/admin?module=ai-management') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AIManagementModule />
      <Search />
    </MemoryRouter>,
  );
}

/** Radix tabs switch on mouse down. */
function pickTab(name: string) {
  const tab = screen.getByRole('tab', { name: new RegExp(`^${name}`) });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
}

describe('AIManagementModule', () => {
  it('renders the AI Management heading', () => {
    renderModule();
    expect(screen.getByRole('heading', { level: 1, name: 'AI Management' })).toBeDefined();
  });

  it('opens on Overview and exposes exactly six tabs', () => {
    renderModule();
    expect(screen.getByText('overview-content')).toBeDefined();
    expect(screen.getAllByRole('tab')).toHaveLength(6);
    expect(screen.getByRole('tab', { name: 'Overview' }).getAttribute('aria-selected')).toBe(
      'true',
    );
  });

  it('shows how many leads are waiting on the Leads tab', () => {
    renderModule();
    expect(screen.getByRole('tab', { name: /^Leads/ }).textContent).toBe('Leads2');
  });

  it('shows how many wills wait for an adviser on the Wills tab', () => {
    renderModule();
    expect(screen.getByRole('tab', { name: /^Wills/ }).textContent).toBe('Wills3');
  });

  it('opens a held will as a page of its own, with its own address, and closes it', () => {
    renderModule('/admin?module=ai-management&tab=wills');
    expect(screen.getByText('wills-content')).toBeDefined();

    fireEvent.click(screen.getByText('open-will'));

    expect(screen.getByText('held-will-w1')).toBeDefined();
    expect(screen.getByTestId('search').textContent).toContain('will=w1');
    expect(screen.queryByRole('heading', { level: 1, name: 'AI Management' })).toBeNull();
    expect(screen.queryAllByRole('tab')).toHaveLength(0);

    fireEvent.click(screen.getByText('close-will'));

    expect(screen.getByText('wills-content')).toBeDefined();
    expect(screen.getByTestId('search').textContent).not.toContain('will=');
    expect(screen.getAllByRole('tab')).toHaveLength(6);
  });

  it('opens the held will named in the address', () => {
    renderModule('/admin?module=ai-management&tab=wills&will=w2');
    expect(screen.getByText('held-will-w2')).toBeDefined();
  });

  it('switches content for every tab and writes the tab to the address', () => {
    renderModule();
    pickTab('Knowledge');
    expect(screen.getByText('knowledge-content')).toBeDefined();
    expect(screen.getByTestId('search').textContent).toContain('tab=knowledge');
    pickTab('Instructions');
    expect(screen.getByText('prompts-content')).toBeDefined();
    pickTab('Feedback');
    expect(screen.getByText('feedback-content')).toBeDefined();
    expect(screen.getByTestId('search').textContent).toContain('tab=feedback');
    pickTab('Leads');
    expect(screen.getByText('leads-content')).toBeDefined();
    expect(screen.queryByText('overview-content')).toBeNull();
    pickTab('Wills');
    expect(screen.getByText('wills-content')).toBeDefined();
    expect(screen.getByTestId('search').textContent).toContain('tab=wills');
    // The module parameter is kept.
    expect(screen.getByTestId('search').textContent).toContain('module=ai-management');
  });

  it('opens the tab named in the address', () => {
    renderModule('/admin?module=ai-management&tab=prompts');
    expect(screen.getByText('prompts-content')).toBeDefined();
    expect(screen.getByRole('tab', { name: 'Instructions' }).getAttribute('aria-selected')).toBe(
      'true',
    );
  });

  it('lets the Overview tab navigate to another tab', () => {
    renderModule();
    fireEvent.click(screen.getByText('go-to-leads'));
    expect(screen.getByText('leads-content')).toBeDefined();
    expect(screen.getByRole('tab', { name: /^Leads/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('search').textContent).toContain('tab=leads');
  });

  it('steps the header and tabs aside while a knowledge entry page is open', () => {
    renderModule('/admin?module=ai-management&tab=knowledge&entry=new');
    expect(screen.getByText('knowledge-content')).toBeDefined();
    expect(screen.queryByRole('heading', { level: 1, name: 'AI Management' })).toBeNull();
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
  });

  it('sets the top-bar breadcrumb to the tab, and to New entry on the entry page', () => {
    const setTrail = vi.fn();
    const { unmount } = render(
      <BreadcrumbContext.Provider value={{ trail: [], setTrail }}>
        <MemoryRouter initialEntries={['/admin?module=ai-management&tab=prompts']}>
          <AIManagementModule />
        </MemoryRouter>
      </BreadcrumbContext.Provider>,
    );
    expect(setTrail).toHaveBeenLastCalledWith([{ label: 'Instructions' }]);
    unmount();

    render(
      <BreadcrumbContext.Provider value={{ trail: [], setTrail }}>
        <MemoryRouter initialEntries={['/admin?module=ai-management&tab=knowledge&entry=new']}>
          <AIManagementModule />
        </MemoryRouter>
      </BreadcrumbContext.Provider>,
    );
    expect(setTrail).toHaveBeenLastCalledWith([
      expect.objectContaining({ label: 'Knowledge' }),
      { label: 'New entry' },
    ]);
  });
});
