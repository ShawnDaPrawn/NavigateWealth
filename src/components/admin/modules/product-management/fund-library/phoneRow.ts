/**
 * Class names that turn a table's row into a card on a phone: its cells stand
 * in three columns, each under its column's name (`data-label` on the cell).
 */
export const ROW =
  'max-md:grid max-md:grid-cols-3 max-md:gap-x-3 max-md:gap-y-3 max-md:p-4 max-md:hover:bg-transparent';
export const CELL = 'max-md:block max-md:p-0! max-md:text-left';
export const LABELLED =
  'max-md:before:mb-0.5 max-md:before:block max-md:before:text-xs max-md:before:text-nw-text-3 max-md:before:content-[attr(data-label)]';
export const FIGURE = `${CELL} ${LABELLED} text-right tabular-nums`;
