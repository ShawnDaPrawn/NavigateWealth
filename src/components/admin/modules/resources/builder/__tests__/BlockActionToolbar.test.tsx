import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils';
import { BlockActionToolbar } from '../components/BlockActionToolbar';

function setup(props: { isFirst?: boolean; isLast?: boolean } = {}) {
  const handlers = { onMove: vi.fn(), onDuplicate: vi.fn(), onDelete: vi.fn() };
  const onBlockClick = vi.fn();
  render(
    <div onClick={onBlockClick}>
      <BlockActionToolbar
        blockId="b1"
        isFirst={props.isFirst ?? false}
        isLast={props.isLast ?? false}
        {...handlers}
      />
    </div>,
  );
  return { ...handlers, onBlockClick };
}

describe('BlockActionToolbar', () => {
  it('acts on its own block without also selecting it', () => {
    const { onMove, onDuplicate, onDelete, onBlockClick } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Move up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move down' }));
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onMove.mock.calls).toEqual([
      ['b1', 'up'],
      ['b1', 'down'],
    ]);
    expect(onDuplicate).toHaveBeenCalledWith('b1');
    expect(onDelete).toHaveBeenCalledWith('b1');
    expect(onBlockClick).not.toHaveBeenCalled();
  });

  it('cannot move the first block up or the last block down', () => {
    setup({ isFirst: true, isLast: true });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Move up' }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Move down' }).disabled).toBe(
      true,
    );
  });
});
