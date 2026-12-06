/**
 * The Legal and Form builder tabs: each mounts the workspace that moved here
 * from Resources. The workspaces have their own tests beside their code.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { lazy } from 'react';

vi.mock('../../resources', () => ({
  // Lazy, as the real barrel hands them out, so the tabs' Suspense is exercised.
  LegalDocumentsManager: lazy(async () => ({ default: () => <div>Legal workspace</div> })),
  FormsWorkspace: lazy(async () => ({
    default: ({ rootLabel }: { rootLabel?: string }) => <div>Forms workspace: {rootLabel}</div>,
  })),
}));

import FormsTab from '../FormsTab';
import LegalTab from '../LegalTab';

describe('Compliance: Legal tab', () => {
  it('shows a loading state, then the legal documents workspace', async () => {
    render(<LegalTab />);
    expect(screen.getByRole('status', { name: 'Loading legal documents' })).toBeDefined();
    expect(await screen.findByText('Legal workspace')).toBeDefined();
  });
});

describe('Compliance: Form builder tab', () => {
  it('shows a loading state, then the forms workspace named for the breadcrumb', async () => {
    render(<FormsTab />);
    expect(screen.getByRole('status', { name: 'Loading the form builder' })).toBeDefined();
    expect(await screen.findByText('Forms workspace: Form builder')).toBeDefined();
  });
});
