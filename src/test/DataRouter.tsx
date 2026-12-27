import { useState, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';

/**
 * A render wrapper with the kind of router the app runs on. `useBlocker`, which the
 * unsaved-changes guard uses, refuses to work inside a plain MemoryRouter.
 */
export function DataRouter({ children }: { children: ReactNode }) {
  const [router] = useState(() => createMemoryRouter([{ path: '*', element: children }]));
  return <RouterProvider router={router} />;
}
