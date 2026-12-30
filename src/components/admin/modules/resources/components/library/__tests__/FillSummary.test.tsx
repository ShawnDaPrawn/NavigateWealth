/**
 * What filling the forms built here from a client did, in words: alone, for
 * several forms, and led by the forms it is about when uploaded PDFs are
 * filled with them (each of those says its own).
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FillSummary } from '../FillSummary';
import { UploadedFillNote } from '../UploadedFillNote';

const thandi = { id: 'c1', firstName: 'Thandi', lastName: 'Mokoena' } as never;
const boxes = [
  { key: 'profile_full_name', label: 'Full name' },
  { key: 'profile_id_number', label: 'Identity number' },
] as never;
const data = { profile_full_name: 'Thandi Mokoena', profile_id_number: '' };

const said = () => screen.getByRole('status').textContent;

describe('FillSummary', () => {
  it('says plainly when none of several forms has a box linked', () => {
    render(<FillSummary client={thandi} boxes={[]} data={{}} hasLetter={false} several />);
    expect(said()).toBe(
      'None of these forms has a box linked to the client record, so nothing is filled in. Edit the form and choose “Fill from the client record” on a question to fill it from here.',
    );
  });

  it('leads with the forms it is about when uploaded PDFs are filled with them', () => {
    render(
      <FillSummary
        client={thandi}
        boxes={boxes}
        data={data}
        hasLetter={false}
        several
        label="The 2 forms built here"
      />,
    );
    expect(said()).toBe(
      'The 2 forms built here: filled 1 of 2 details from Thandi Mokoena’s record. Not on the record: Identity number. Add it to the client’s profile, or write it in on the printed form.',
    );
  });

  it('says what a letter took from the record, and when it takes nothing', () => {
    const letter = render(
      <FillSummary
        client={thandi}
        boxes={[
          { key: 'client.addressee', label: 'Name' },
          { key: 'client.addressLines', label: 'Address' },
        ]}
        data={{ 'client.addressee': 'Ms Thandi Mokoena', 'client.addressLines': '' }}
        hasLetter
        several={false}
      />,
    );
    expect(said()).toMatch(/^Filled 1 of 2 details .* Not on the record: Address\./);
    letter.unmount();
    render(<FillSummary client={thandi} boxes={[]} data={{}} hasLetter several={false} />);
    expect(said()).toBe(
      'This letter names its own recipient and no detail of the client, so nothing is filled in.',
    );
  });

  it('says a labelled form with no box linked prints blank', () => {
    render(
      <FillSummary
        client={thandi}
        boxes={[]}
        data={{}}
        hasLetter={false}
        several={false}
        label="Client consent form"
      />,
    );
    expect(said()).toMatch(
      /^Client consent form: no box is linked to the client record, so it prints blank\./,
    );
  });
});

describe('UploadedFillNote', () => {
  it('leads with the PDF’s name among several', () => {
    render(
      <UploadedFillNote
        client={thandi}
        linkedCount={2}
        filledCount={1}
        missing={['ID number']}
        label="Allan Gray application"
      />,
    );
    expect(said()).toBe(
      'Allan Gray application: filled 1 of 2 linked boxes from Thandi Mokoena’s record. Not on the record: ID number. Add it to the client’s profile, or write it in on the printed form.',
    );
  });

  it('names what is on the record and did not go into its box', () => {
    render(
      <UploadedFillNote
        client={thandi}
        linkedCount={3}
        filledCount={1}
        missing={[]}
        refused={['ID number', 'Marital status']}
      />,
    );
    expect(said()).toBe(
      'Filled 1 of 3 linked boxes from Thandi Mokoena’s record. Could not be filled in: ID number and Marital status. Write them in on the printed form.',
    );
  });

  it('says an unlinked PDF among several prints blank', () => {
    render(<UploadedFillNote client={thandi} linkedCount={0} missing={[]} label="Discovery" />);
    expect(said()).toBe(
      'Discovery: no box on this PDF is linked to the client record yet, so it prints blank.',
    );
  });

  it('says nothing until the PDF is filled', () => {
    const view = render(<UploadedFillNote client={thandi} linkedCount={2} missing={[]} />);
    expect(view.container.textContent).toBe('');
  });
});
