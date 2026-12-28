/**
 * Pressing a field in the palette only coloured it. Dragging was the one way
 * to place a field, so it could not be done with the keyboard at all.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils';
import type { EsignField, SignerFormData } from '../../../types';
import { FieldPalette } from '../../FieldPalette';
import { spotInView } from '../../placementMath';
import { placeInView } from '../placeInView';

const signer: SignerFormData = {
  recipientKey: 'r1',
  name: 'Sam Example',
  email: 'sam@example.invalid',
  role: 'Signer',
  order: 1,
  otpRequired: false,
};

/** Two A4 pages under each other at full size, and a window of 600 by 600. */
const page = (top: number) => ({
  rect: { left: 0, top, width: 595, height: 842 },
  widthPts: 595,
  heightPts: 842,
});
const view = { left: 0, top: 0, width: 600, height: 600 };
const size = { width: 150, height: 50 };

describe('the palette', () => {
  const show = (props: { selectedSignerId?: string; disabled?: boolean } = {}) => {
    const onAddField = vi.fn();
    render(
      <FieldPalette
        signers={[signer]}
        fields={[]}
        onAddField={onAddField}
        onUpdateField={vi.fn()}
        onDeleteField={vi.fn()}
        selectedSignerId="r1"
        {...props}
      />,
    );
    return onAddField;
  };

  it('places a field by mouse, and by keyboard, for the signer that is chosen', () => {
    const onAddField = show();
    const tile = screen.getByRole('button', { name: /^Signature/ });
    fireEvent.click(tile);
    expect(onAddField).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: 'signature', signer_id: 'r1' }),
    );
    expect(tile.tabIndex).toBe(0);
    fireEvent.keyDown(tile, { key: 'Enter' });
    fireEvent.keyDown(tile, { key: ' ' });
    fireEvent.keyDown(tile, { key: 'a' });
    expect(onAddField).toHaveBeenCalledTimes(3);
  });

  it('keeps what a ready-made field brings along', () => {
    const onAddField = show();
    fireEvent.click(screen.getByRole('button', { name: /^Full name/ }));
    const [field] = onAddField.mock.calls[0];
    expect(field.metadata).toBeTruthy();
  });

  it.each([{ selectedSignerId: undefined }, { disabled: true }])(
    'does nothing with %o',
    (props) => {
      const onAddField = show(props);
      const tile = screen.getByRole('button', { name: /^Signature/ });
      fireEvent.click(tile);
      fireEvent.keyDown(tile, { key: 'Enter' });
      expect(onAddField).not.toHaveBeenCalled();
      expect(tile.getAttribute('aria-disabled')).toBe('true');
    },
  );
});

describe('where a pressed field goes', () => {
  it('is the middle of the page in view', () => {
    const spot = spotInView(view, [page(0), page(880)], size, []);
    expect(spot.page).toBe(1);
    expect(spot.x).toBeCloseTo(((595 / 2 - 75) / 595) * 100);
    expect(spot.y).toBeCloseTo(((300 - 25) / 842) * 100);
    // Scrolled down: most of what is in view is the second page.
    expect(spotInView(view, [page(-700), page(180)], size, [])).toMatchObject({ page: 2 });
  });

  it('is below the fields that are already there, and on the page', () => {
    const placed: Array<{ page: number; x: number; y: number; width: number; height: number }> = [];
    for (let i = 0; i < 6; i += 1) {
      placed.push({ ...size, ...spotInView(view, [page(0)], size, placed) });
    }
    const tops = placed.map((field) => field.y);
    expect(new Set(tops).size).toBe(6);
    tops.slice(1).forEach((y, i) => expect(y - tops[i]).toBeGreaterThan((50 / 842) * 100));
    // No room is left below the middle: it goes to the middle, not off the page.
    const full = Array.from({ length: 20 }, (_, i) => ({ ...size, page: 1, x: 30, y: i * 5 }));
    expect(spotInView(view, [page(0)], size, full).y).toBeCloseTo(tops[0]);
    // Another page's fields are not in the way.
    expect(spotInView(view, [page(0)], size, [{ ...placed[0], page: 2 }]).y).toBeCloseTo(tops[0]);
  });

  it('reads the pages from the screen, and has an answer before there are any', () => {
    const canvas = document.createElement('div');
    canvas.innerHTML = '<div class="page-container"></div><div class="page-container"></div>';
    const rect = (el: Element, box: object) =>
      vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(box as DOMRect);
    rect(canvas, view);
    rect(canvas.children[0], { left: 0, top: -800, width: 595, height: 842 });
    rect(canvas.children[1], { left: 0, top: 80, width: 595, height: 842 });
    const field = { type: 'signature', signer_id: 'r1' } as Partial<EsignField>;
    expect(placeInView(field, canvas, [])).toMatchObject({ ...field, page: 2 });
    expect(placeInView(field, document.createElement('div'), [])).toMatchObject({ page: 1 });
    expect(placeInView(field, null, [])).toMatchObject(field);
  });
});
