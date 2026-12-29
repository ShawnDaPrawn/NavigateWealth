/** The Overview's detail sections: rows that open, closed at first. */
import type { ReactNode } from 'react';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '../../../../../ui/accordion';

export function OverviewPanels({ children }: { children: ReactNode }) {
  return (
    <Accordion type="multiple" defaultValue={[]} className="space-y-3">
      {children}
    </Accordion>
  );
}

export function OverviewPanel({
  value,
  header,
  children,
}: {
  value: string;
  header: ReactNode;
  children: ReactNode;
}) {
  return (
    <AccordionItem
      value={value}
      className="overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm"
    >
      <AccordionTrigger className="bg-gray-50/40 px-5 py-3.5 hover:bg-gray-50/60 hover:no-underline data-[state=open]:border-b data-[state=open]:border-gray-100">
        <div className="flex min-w-0 flex-1 items-center gap-3">{header}</div>
      </AccordionTrigger>
      <AccordionContent className="px-0 pb-0">{children}</AccordionContent>
    </AccordionItem>
  );
}
