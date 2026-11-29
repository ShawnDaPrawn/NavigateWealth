/** Download one register, or all of them, as a branded Excel workbook. */
import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import {
  REGISTERS,
  type RegisterDefinition,
  type RegisterEntry,
} from '../../../../../shared/compliance';
import { complianceApi, errorText } from '../api';
import { today } from '../format';
import {
  buildRegisterSheet,
  registerFilename,
  saveWorkbook,
  writeRegistersWorkbook,
  type RegisterSheet,
} from './excel';
import { statusTone } from './registerHelpers';

export function useRegisterDownload() {
  const [busy, setBusy] = useState(false);

  const save = useCallback(async (sheets: RegisterSheet[], filename: string) => {
    const buffer = await writeRegistersWorkbook(sheets, statusTone);
    saveWorkbook(buffer, filename);
  }, []);

  /** One register. `entries` are already narrowed to the chosen year, if any. */
  const downloadOne = useCallback(
    async (definition: RegisterDefinition, entries: readonly RegisterEntry[], year: string) => {
      setBusy(true);
      try {
        const exportedOn = today();
        await save(
          [buildRegisterSheet(definition, entries, { exportedOn, year })],
          registerFilename(definition.name, exportedOn, year),
        );
        toast.success('Excel file downloaded');
      } catch (error) {
        toast.error(errorText(error, 'The Excel file could not be made. Try again.'));
      } finally {
        setBusy(false);
      }
    },
    [save],
  );

  /** One workbook, a sheet per register. The restricted one only for the compliance officer. */
  const downloadAll = useCallback(
    async (canApprove: boolean) => {
      setBusy(true);
      try {
        const exportedOn = today();
        const included = REGISTERS.filter((r) => !r.restricted || canApprove);
        const loaded = await Promise.all(
          included.map(async (definition) => ({
            definition,
            entries: await complianceApi.register(definition.id),
          })),
        );
        const taken = new Set<string>();
        const sheets = loaded.map(({ definition, entries }) => {
          const sheet = buildRegisterSheet(definition, entries, { exportedOn, taken });
          taken.add(sheet.sheetName.toLowerCase());
          return sheet;
        });
        await save(sheets, `Navigate Wealth compliance registers ${exportedOn}.xlsx`);
        const skipped = REGISTERS.length - included.length;
        toast.success(
          skipped
            ? `${sheets.length} registers downloaded. The Reports to the FIC register is left out: only the compliance officer can open it.`
            : `${sheets.length} registers downloaded`,
        );
      } catch (error) {
        toast.error(errorText(error, 'The registers could not be downloaded. Try again.'));
      } finally {
        setBusy(false);
      }
    },
    [save],
  );

  return { busy, downloadOne, downloadAll };
}
