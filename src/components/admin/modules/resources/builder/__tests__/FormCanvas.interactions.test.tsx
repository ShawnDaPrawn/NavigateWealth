import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, within } from '@/test/utils';
import { FormCanvas } from '../FormCanvas';
import { useBuilderShortcuts } from '../hooks/useBuilderShortcuts';
import { blockSummary, formCounts, sectionContext } from '../shell/blockCatalogue';
import type { FormBlock } from '../types';

const heading: FormBlock = {
  id: 'header',
  type: 'section_header',
  data: { number: '1.', title: 'Details' },
};
const grid: FormBlock = {
  id: 'grid',
  type: 'field_grid',
  data: { columns: 2, fields: [{ key: 'city', label: 'City', required: true }] },
};
const page: FormBlock = { id: 'break', type: 'page_break', data: {} };
const clause: FormBlock = {
  id: 'clause',
  type: 'text',
  data: { content: '<p>Additional terms.</p>' },
  visibilityRule: {
    matchAny: false,
    conditions: [{ fieldKey: 'city', operator: 'equals', value: 'Pretoria' }],
  },
};
const group: FormBlock = { id: 'group', type: 'container', data: { blocks: [clause] } };
const basic = {
  blocks: [heading, grid, page, clause],
  docTitle: 'Consent',
  selectedBlockId: null,
  onSelectBlock: vi.fn(),
};
const button = (name: string) => screen.getByRole('button', { name });

describe('form and letter pages', () => {
  it('labels conditional blocks from earlier pages and removes only the selected page break', () => {
    const select = vi.fn();
    const remove = vi.fn();
    const { container } = render(
      <FormCanvas
        {...basic}
        onSelectBlock={select}
        onDeleteBlock={remove}
        selectedBlockId={page.id}
      />,
    );
    const pages = container.querySelectorAll('.nw-form-page');
    expect(pages).toHaveLength(2);
    expect(pages[0].textContent).toContain('Page 1 of 2');
    expect(pages[1].querySelector('.nw-running-title')?.textContent).toBe('Consent');
    expect(screen.getByText('Shown when City is “Pretoria”')).toBeTruthy();
    fireEvent.click(screen.getByText('Additional terms.'));
    expect(select).toHaveBeenCalledWith(clause.id);
    expect(button('Page break').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(button('Page break'));
    expect(select).toHaveBeenLastCalledWith(page.id);
    fireEvent.click(button('Delete this page break'));
    expect(remove).toHaveBeenCalledExactlyOnceWith(page.id);
  });

  it('keeps the letterhead on the first page and all signatures on the last', () => {
    const letterMeta = {
      date: '12 May 2026',
      reference: 'ref-7',
      subject: 'Review',
      closing: 'Kind regards',
      recipients: [
        { name: 'Ava', company: 'Example', title: 'Manager', address: 'Road 1' },
        { name: 'Ben' },
      ],
      signatories: [{ name: 'Chris', title: 'Adviser' }, { name: 'Dee' }],
      fontSize: 12,
      lineHeight: 1.8,
    };
    const { container } = render(
      <FormCanvas
        {...basic}
        category="Letters"
        letterMeta={letterMeta}
        blocks={[heading, page, { ...heading, id: 'two' }]}
      />,
    );
    const [first, last] = container.querySelectorAll<HTMLElement>('.pdf-preview-container');
    for (const label of ['Ava', 'Ben', 'Road 1', 'Manager', 'Example', '12 May 2026', 'Page 1/2']) {
      expect(within(first).getByText(label)).toBeTruthy();
      expect(within(last).queryByText(label)).toBeNull();
    }
    expect(first.querySelector('.letter-subject')?.textContent).toMatch(/Ref: ref-7.*RE: Review/);
    expect(first.querySelector('.letter-closing')).toBeNull();
    for (const label of ['Consent — Page 2', 'Kind regards,', 'Chris', 'Dee', 'Page 2/2'])
      expect(within(last).getByText(label)).toBeTruthy();
  });

  it('distinguishes placeholders from a named subject and supports legacy letter recipients', () => {
    const props = { ...basic, category: 'Letters', blocks: [] };
    const { container, rerender } = render(<FormCanvas {...props} docTitle="Company Letter" />);
    expect(screen.getByText(/Recipient Name/)).toBeTruthy();
    expect(screen.getByText(/Subject of correspondence/)).toBeTruthy();
    expect(screen.getByText(/No blocks yet/)).toBeTruthy();
    rerender(<FormCanvas {...props} letterMeta={{ recipientName: 'Kim', signatoryName: 'Jo' }} />);
    expect(screen.getByText('Kim')).toBeTruthy();
    expect(screen.getByText('Jo')).toBeTruthy();
    expect(container.querySelector('.letter-subject')?.textContent).toBe('RE: Consent');
  });
});

// jsdom has no native drag data store or page geometry.
const toolbox = 'application/x-block-type';
function transfer(entries: Record<string, string> = {}) {
  return {
    get types() {
      return Object.keys(entries);
    },
    getData: (type: string) => entries[type] ?? '',
    setData: (type: string, value: string) => {
      entries[type] = value;
    },
    dropEffect: 'none',
  };
}
function drag(
  target: Element,
  event: string,
  dataTransfer: ReturnType<typeof transfer>,
  clientY = 0,
) {
  const mouse = new MouseEvent(event, { bubbles: true, cancelable: true, clientY });
  fireEvent(target, Object.assign(mouse, { dataTransfer }));
}

describe('dragging blocks', () => {
  it.each([
    ['header', 'clause', 20, 0, 3],
    ['clause', 'header', 0, 3, 0],
  ] as const)(
    'moves %s across a page break to %s accounting for the removed block',
    async (from, to, y, source, destination) => {
      const reorder = vi.fn();
      const { container } = render(<FormCanvas {...basic} onReorderBlocks={reorder} />);
      const block = (id: string) => container.querySelector('[data-block-id="' + id + '"]')!;
      const target = block(to);
      vi.spyOn(target, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 20));
      const data = transfer();
      drag(block(from), 'dragstart', data);
      // The canvas waits one tick for the browser to capture the drag image.
      await act(() => new Promise<void>((done) => setTimeout(done, 0)));
      expect(data.getData('text/plain')).toBe(from);
      expect(data.getData('text/x-source')).toBe('canvas');
      drag(target, 'dragover', data, y);
      drag(target, 'drop', data, y);
      drag(block(from), 'dragend', data);
      expect(reorder).toHaveBeenCalledExactlyOnceWith(source, destination);
    },
  );

  it('moves a block into a container, refuses self-nesting and routes toolbox drops only to the container', () => {
    const move = vi.fn();
    const add = vi.fn();
    const append = vi.fn();
    render(
      <FormCanvas
        {...basic}
        blocks={[heading, group]}
        onMoveBlockToContainer={move}
        onAddBlockToContainer={add}
        onAddToolboxBlock={append}
      />,
    );
    const inside = screen.getByText('Additional terms.');
    const item = transfer({ [toolbox]: 'signature' });
    drag(inside, 'dragover', item);
    expect(screen.getByText('Drop inside container')).toBeTruthy();
    drag(inside, 'dragleave', item);
    expect(screen.queryByText('Drop inside container')).toBeNull();
    drag(inside, 'drop', item);
    expect(add).toHaveBeenCalledExactlyOnceWith('signature', group.id);
    for (const id of [group.id, heading.id]) {
      const existing = transfer({ 'text/plain': id });
      drag(inside, 'dragover', existing);
      drag(inside, 'drop', existing);
    }
    expect(move).toHaveBeenCalledExactlyOnceWith(heading.id, group.id);
    expect(append).not.toHaveBeenCalled();
  });

  it('appends a toolbox block on the page background while ignoring external text', () => {
    const add = vi.fn();
    render(<FormCanvas {...basic} blocks={[]} onAddToolboxBlock={add} />);
    const background = screen.getByText(/No blocks yet/);
    const data = transfer({ [toolbox]: 'signature' });
    drag(background, 'dragover', data);
    expect(data.dropEffect).toBe('copy');
    drag(background, 'drop', data);
    drag(background, 'drop', transfer({ 'text/plain': 'external' }));
    expect(add).toHaveBeenCalledExactlyOnceWith('signature');
  });

  // The drop currently bubbles to the background, which appends a second copy.
  it.fails('inserts a toolbox block once at the drop point without appending a second copy', () => {
    const add = vi.fn();
    render(<FormCanvas {...basic} onAddToolboxBlock={add} />);
    const target = screen.getByText('Details');
    const data = transfer({ [toolbox]: 'signature' });
    drag(target, 'dragover', data, 20);
    drag(target, 'drop', data, 20);
    expect(add.mock.calls).toEqual([['signature', 1]]);
  });
});

describe('builder outline', () => {
  it('counts nested fields and rules, and finds the nearest section', () => {
    const nested = { ...group, data: { blocks: [grid, clause] } };
    const blocks = [heading, page, nested];
    expect(formCounts(blocks)).toEqual({
      sections: 1,
      pages: 2,
      questions: 1,
      required: 1,
      rules: 1,
    });
    expect(sectionContext(blocks, nested.id)).toBe('Section 1 · Details');
    expect(blockSummary(nested)).toBe('2 blocks inside');
    expect(blockSummary(group)).toBe('1 block inside');
  });

  it.each([
    ['radio_options', { label: ' Pick one ' }, 'Pick one'],
    ['compliance_question', { question: 'Insured?' }, 'Insured?'],
    ['signature', { signatories: [{ label: 'A' }, {}, { label: 'B' }] }, 'A, B'],
    ['non_breaking_signature', { signatories: [] }, ''],
    ['fine_print', { content: '<em>Read</em> &amp; agree. More text.' }, 'Read & agree.'],
    ['smart_clause', { text: 'Term! Another sentence' }, 'Term!'],
    ['clause_initial', { title: 'Terms&nbsp; apply' }, 'Terms apply'],
    ['instructional_callout', { title: 'Note' }, 'Note'],
    ['attachment_placeholder', { label: 'Proof' }, 'Proof'],
  ] as const)('summarises %s for the outline', (type, data, summary) => {
    expect(blockSummary({ id: 'x', type, data })).toBe(summary);
  });
});

describe('keyboard navigation', () => {
  function setup() {
    const actions = {
      onSave: vi.fn(),
      undo: vi.fn(),
      redo: vi.fn(),
      onMove: vi.fn(),
      onDuplicate: vi.fn(),
      onDelete: vi.fn(),
      onDeselect: vi.fn(),
      onShowShortcuts: vi.fn(),
    };
    const hook = renderHook(
      (id: string | null) => useBuilderShortcuts({ ...actions, selectedBlockId: id }),
      { initialProps: 'first' as string | null },
    );
    return { ...hook, ...actions };
  }
  const key = (key: string, options: KeyboardEventInit = {}, target: Element = document.body) =>
    fireEvent.keyDown(target, { key, ...options });
  it('routes editing commands to the current selection and removes shortcuts on unmount', () => {
    const actions = setup();
    expect(key('ArrowUp', { altKey: true })).toBe(false);
    expect(actions.onMove).toHaveBeenCalledWith('first', 'up');
    actions.rerender('second');
    key('ArrowDown', { altKey: true });
    key('d', { metaKey: true });
    key('Delete');
    key('Backspace');
    key('Escape');
    expect(actions.onMove).toHaveBeenLastCalledWith('second', 'down');
    expect(actions.onDuplicate).toHaveBeenCalledExactlyOnceWith('second');
    expect(actions.onDelete.mock.calls).toEqual([['second'], ['second']]);
    expect(actions.onDeselect).toHaveBeenCalledTimes(1);
    actions.rerender(null);
    expect(key('Delete')).toBe(true);
    key('?');
    actions.unmount();
    key('?');
    expect(actions.onShowShortcuts).toHaveBeenCalledTimes(1);
  });
  it('preserves native editing and menu commands while allowing save from a field', () => {
    const actions = setup();
    const { container } = render(
      <>
        <input />
        <textarea />
        <select />
        <div role="menu">
          <button>Menu</button>
        </div>
      </>,
    );
    const ctrl = { ctrlKey: true };
    for (const field of container.querySelectorAll('input,textarea,select')) {
      expect(key('Delete', {}, field)).toBe(true);
      expect(key('z', ctrl, field)).toBe(true);
    }
    expect(actions.onDelete).not.toHaveBeenCalled();
    key('s', ctrl, button('Menu'));
    expect(actions.onSave).not.toHaveBeenCalled();
    key('s', ctrl, screen.getByRole('combobox'));
    expect(actions.onSave).toHaveBeenCalledTimes(1);
    expect(actions.undo).not.toHaveBeenCalled();
    key('z', ctrl);
    key('Z', ctrl);
    key('z', { ...ctrl, shiftKey: true });
    key('y', ctrl);
    expect(actions.undo).toHaveBeenCalledTimes(1);
    expect(actions.redo).toHaveBeenCalledTimes(3);
  });
});
