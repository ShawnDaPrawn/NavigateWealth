import { describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';

vi.mock('../../../roaModuleRuntime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../roaModuleRuntime')>()),
  getFallbackRuntimeModules: () => [],
}));

import { RoAStepModules } from '../RoAStepModules';
import type { RoADraft, RoAModule } from '../../../types';

const mockModule: RoAModule = {
  id: 'medical_aid',
  title: 'Medical Aid',
  description: 'Medical aid advice module',
  category: 'Risk',
  fields: [],
  disclosures: [],
  compileOrder: [],
};

describe('RoAStepModules', () => {
  it('renders without crashing with null draft', () => {
    const { container } = render(<RoAStepModules draft={null} onUpdate={vi.fn()} modules={[]} />);
    expect(container.firstChild).toBeDefined();
  });

  it('renders heading', () => {
    render(<RoAStepModules draft={null} onUpdate={vi.fn()} modules={[]} />);
    expect(screen.getByText('Select advice modules')).toBeDefined();
  });

  it('renders module in library', () => {
    render(<RoAStepModules draft={null} onUpdate={vi.fn()} modules={[mockModule]} />);
    expect(screen.getByText('Medical Aid')).toBeDefined();
  });

  it('renders empty state when no modules match filter', () => {
    render(<RoAStepModules draft={null} onUpdate={vi.fn()} modules={[]} />);
    expect(screen.getByText(/No modules match/i)).toBeDefined();
  });

  it('shows selected module count', () => {
    render(<RoAStepModules draft={null} onUpdate={vi.fn()} modules={[mockModule]} />);
    expect(screen.getByText(/0 module/i)).toBeDefined();
  });

  it('filters modules by search', () => {
    const anotherModule: RoAModule = {
      ...mockModule,
      id: 'retirement',
      title: 'Retirement Planning',
      description: 'Retirement advice',
    };
    render(
      <RoAStepModules draft={null} onUpdate={vi.fn()} modules={[mockModule, anotherModule]} />,
    );
    const input = screen.getByPlaceholderText(/Title, category/i);
    fireEvent.change(input, { target: { value: 'Retirement' } });
    expect(screen.queryByText('Medical Aid')).toBeNull();
    expect(screen.getByText('Retirement Planning')).toBeDefined();
  });

  describe('how far a chosen module is', () => {
    const field = { key: 'cover', label: 'Cover', type: 'text', required: true } as const;
    const form: RoAModule = { ...mockModule, authoringMode: 'form', fields: [field] };
    const talk: RoAModule = { ...mockModule, authoringMode: 'conversation' };
    const show = (module: RoAModule, more: Partial<RoADraft>) =>
      render(
        <RoAStepModules
          draft={{ selectedModules: [module.id], moduleData: {}, ...more } as RoADraft}
          onUpdate={vi.fn()}
          modules={[module]}
        />,
      );

    it('says of a conversation where it stands, not how many answers a form would miss', () => {
      const { rerender } = show(talk, {});
      expect(screen.queryByText(/% complete/)).toBeNull();
      expect(screen.queryByText('In progress')).toBeNull();
      const at = (status: 'in_progress' | 'complete') =>
        rerender(
          <RoAStepModules
            draft={
              {
                selectedModules: [talk.id],
                moduleData: {},
                moduleConversationStatus: { [talk.id]: status },
              } as unknown as RoADraft
            }
            onUpdate={vi.fn()}
            modules={[talk]}
          />,
        );
      at('in_progress');
      expect(screen.getByText('In progress')).toBeDefined();
      at('complete');
      expect(screen.getByText('Complete')).toBeDefined();
      expect(screen.queryByText(/% complete/)).toBeNull();
    });

    it('counts the required answers of a form', () => {
      show(form, {});
      expect(screen.getByText('0% complete')).toBeDefined();
      expect(screen.queryByText('Complete')).toBeNull();
      cleanup();
      show(form, { moduleData: { [form.id]: { cover: 'Life' } } as RoADraft['moduleData'] });
      expect(screen.getByText('100% complete')).toBeDefined();
      expect(screen.getByText('Complete')).toBeDefined();
    });
  });

  it('renders non-empty container', () => {
    const { container } = render(
      <RoAStepModules draft={null} onUpdate={vi.fn()} modules={[mockModule]} />,
    );
    expect(container.innerHTML.length).toBeGreaterThan(0);
  });
});
