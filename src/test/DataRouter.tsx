import { createContext, useContext, useState, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider, type InitialEntry } from 'react-router';

// The router keeps the page it was made with, so what is rendered now reaches it from outside.
const Rendered = createContext<ReactNode>(null);
const Page = () => <>{useContext(Rendered)}</>;

/**
 * A render wrapper with the kind of router the app runs on. `useBlocker`, which the
 * unsaved-changes guard uses, refuses to work inside a plain MemoryRouter.
 */
export function DataRouter({
  children,
  initialEntries,
}: {
  children: ReactNode;
  initialEntries?: InitialEntry[];
}) {
  const [router] = useState(() =>
    createMemoryRouter([{ path: '*', element: <Page /> }], { initialEntries }),
  );
  return (
    <Rendered.Provider value={children}>
      <RouterProvider router={router} />
    </Rendered.Provider>
  );
}
