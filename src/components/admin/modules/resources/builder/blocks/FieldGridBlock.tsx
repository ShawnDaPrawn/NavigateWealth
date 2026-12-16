import { Grid3x3 } from 'lucide-react';
import { BlockDefinition } from '../registry';
import { FieldGridData } from '../types';
import { GridFieldsEditor } from '../components/GridFieldsEditor';

const GRID_COLS: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
};

export const FieldGridBlock: BlockDefinition = {
  type: 'field_grid',
  label: 'Field Grid',
  icon: Grid3x3,
  category: 'data_entry',
  description: 'Label-Input pairs',
  initialData: {
    columns: 2,
    fields: [{ label: 'First Name' }, { label: 'Last Name' }],
  },
  render: ({ block }) => {
    const data = block.data as FieldGridData;
    const gridCols = GRID_COLS[data.columns] ?? 'grid-cols-2';
    return (
      <div className={`grid ${gridCols} gap-4`}>
        {data.fields.map((field, i) => (
          <div key={i} className="flex flex-col gap-1">
            <div className="font-bold text-[9px] bg-gray-50 p-1 border border-gray-200">
              {field.label}
            </div>
            <div className="min-h-8 border border-gray-200 p-1 text-[9.5px]">
              {field.key ? (
                <span className="text-purple-600 font-mono text-[8.5px] bg-purple-50 px-1 rounded">{`{{${field.key}}}`}</span>
              ) : (
                ''
              )}
            </div>
          </div>
        ))}
      </div>
    );
  },
  editor: GridFieldsEditor,
};
