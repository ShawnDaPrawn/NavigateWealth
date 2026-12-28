import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { WordListField } from '../WordListField';

function Specialties({ look }: { look: 'lines' | 'chips' }) {
  const [words, setWords] = useState(['Retirement']);
  return (
    <>
      <WordListField
        label="Specialties"
        addLabel="Add specialty"
        words={words}
        onChange={setWords}
        look={look}
      />
      <output>{words.join(' + ')}</output>
    </>
  );
}

const stored = () => screen.getByRole('status').textContent;

describe('WordListField', () => {
  it.each(['lines', 'chips'] as const)('adds and takes away an entry (%s)', (look) => {
    render(<Specialties look={look} />);
    const box = screen.getByRole<HTMLInputElement>('textbox', { name: 'Specialties' });
    const add = screen.getByRole<HTMLButtonElement>('button', { name: 'Add specialty' });
    expect(add.disabled).toBe(true);

    fireEvent.change(box, { target: { value: '  Tax ' } });
    fireEvent.click(add);
    expect(stored()).toBe('Retirement + Tax');
    expect(box.value).toBe('');

    fireEvent.change(box, { target: { value: 'Estates' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(stored()).toBe('Retirement + Tax + Estates');

    fireEvent.click(screen.getByRole('button', { name: 'Remove Retirement' }));
    expect(stored()).toBe('Tax + Estates');
  });

  it('keeps one entry of each, and what was typed stays to be changed', () => {
    render(<Specialties look="chips" />);
    const box = screen.getByRole<HTMLInputElement>('textbox', { name: 'Specialties' });
    fireEvent.change(box, { target: { value: 'Retirement' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(stored()).toBe('Retirement');
    expect(box.value).toBe('Retirement');
  });
});
