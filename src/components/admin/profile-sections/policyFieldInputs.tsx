/**
 * Per-type input rendering for one policy form field. A plain JSX-returning
 * function, not a component: PolicyFormDialog calls it through a thin adapter
 * so the render tree stays as it was.
 *
 * The assumptions tool used to be injected as a `React.ComponentType` prop,
 * because PolicyFormDialog declared it inside its own body. That indirection
 * is gone: it is imported directly here, so its identity is fixed at module
 * load and a parent re-render can no longer remount it.
 */
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Textarea } from '../../ui/textarea';
import { Switch } from '../../ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { CurrencyInputField } from '../../ui/currency-input';
import { NumberInputField } from '../../ui/number-input';
import type { PolicyFieldValue, ProductField } from './policyFormModel';
import { BeneficiaryTableInput } from './BeneficiaryTableInput';
import { FundTableInput } from './FundTableInput';
import { fieldSettings } from './fieldSettings';
import { PolicyAssumptionsTool } from './PolicyAssumptionsTool';

export function renderPolicyFieldInput({
  field,
  formData,
  setFormData,
  errors,
  handleFieldChange,
  recalcMaturityValues,
  tableStructure,
  openAssumptions = false,
}: {
  field: ProductField;
  formData: Record<string, unknown>;
  setFormData: React.Dispatch<React.SetStateAction<Record<string, unknown>>>;
  errors: Record<string, string>;
  handleFieldChange: (fieldId: string, value: PolicyFieldValue) => void;
  recalcMaturityValues: (data: Record<string, unknown>) => Record<string, unknown>;
  tableStructure: ProductField[];
  /** Open the assumptions tool on its first render. */
  openAssumptions?: boolean;
}) {
  // formData is Record<string, unknown>; coerce to string for input/select
  // bindings (the boolean case below reads formData[field.id] directly).
  const value = (formData[field.id] || '') as string;
  const hasError = !!errors[field.id];

  // Normalize type to lowercase for safety
  const fieldType = (field.type || 'text').toLowerCase();

  switch (fieldType) {
    case 'text':
      return (
        <div key={field.id} className="space-y-2">
          <Label htmlFor={field.id}>
            {field.name}
            {field.required && <span className="text-red-500 ml-1">*</span>}
          </Label>
          <Input
            id={field.id}
            value={value}
            onChange={(e) => handleFieldChange(field.id, e.target.value)}
            placeholder={`Enter ${field.name.toLowerCase()}`}
            className={hasError ? 'border-red-500' : ''}
          />
          {hasError && <p className="text-xs text-red-500">{errors[field.id]}</p>}
        </div>
      );

    case 'number':
      return (
        <div key={field.id} className="space-y-2">
          <Label htmlFor={field.id}>
            {field.name}
            {field.required && <span className="text-red-500 ml-1">*</span>}
          </Label>
          <NumberInputField
            id={field.id}
            decimals={2}
            value={value}
            onChange={(e) => handleFieldChange(field.id, e.target.value)}
            placeholder={`Enter ${field.name.toLowerCase()}`}
            className={hasError ? 'border-red-500' : ''}
          />
          {hasError && <p className="text-xs text-red-500">{errors[field.id]}</p>}
        </div>
      );

    case 'currency':
      return (
        <div key={field.id} className="space-y-2">
          <div className="flex justify-between items-end min-h-5 gap-2">
            <Label htmlFor={field.id}>
              {field.name}
              {field.required && <span className="text-red-500 ml-1">*</span>}
            </Label>

            {/* Assumptions + explicit recalculate (drivers may use legacy keyIds, e.g. retirement_fund_value) */}
            {(field.keyId === 'retirement_estimated_maturity_value' ||
              field.keyId === 'invest_maturity_value') && (
              <div className="flex items-center gap-1.5 shrink-0">
                <PolicyAssumptionsTool
                  field={field}
                  tableStructure={tableStructure}
                  formData={formData}
                  handleFieldChange={handleFieldChange}
                  defaultOpen={openAssumptions}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-6 text-xs px-2 border-dashed border-slate-300 text-slate-700 hover:bg-slate-50"
                  onClick={() => setFormData((prev) => recalcMaturityValues({ ...prev }))}
                >
                  Recalculate
                </Button>
              </div>
            )}
          </div>

          <CurrencyInputField
            id={field.id}
            value={value}
            onChange={(e) => handleFieldChange(field.id, e.target.value)}
            placeholder="0.00"
            className={hasError ? 'border-red-500' : ''}
            // If calculated, maybe make it read-only? User said "Assumptions can be edited", implies result is output.
            // But usually users want to override manually too. I'll leave it editable.
          />
          {hasError && <p className="text-xs text-red-500">{errors[field.id]}</p>}
        </div>
      );

    case 'percentage':
      return (
        <div key={field.id} className="space-y-2">
          <Label htmlFor={field.id}>
            {field.name}
            {field.required && <span className="text-red-500 ml-1">*</span>}
          </Label>
          <div className="relative">
            <NumberInputField
              id={field.id}
              decimals={2}
              value={value}
              onChange={(e) => handleFieldChange(field.id, e.target.value)}
              placeholder="0"
              className={`pr-8 ${hasError ? 'border-red-500' : ''}`}
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500">%</span>
          </div>
          {hasError && <p className="text-xs text-red-500">{errors[field.id]}</p>}
        </div>
      );

    case 'date':
    case 'date_inception':
    case 'date_maturity': // Explicitly handle maturity date if named this way
      return (
        <div key={field.id} className="space-y-2">
          <Label htmlFor={field.id}>
            {field.name}
            {field.required && <span className="text-red-500 ml-1">*</span>}
          </Label>
          <Input
            id={field.id}
            type="date"
            value={value}
            onChange={(e) => handleFieldChange(field.id, e.target.value)}
            className={hasError ? 'border-red-500' : ''}
          />
          {hasError && <p className="text-xs text-red-500">{errors[field.id]}</p>}
        </div>
      );

    case 'boolean':
      return (
        <div key={field.id} className="flex items-center justify-between space-y-2">
          <Label htmlFor={field.id}>
            {field.name}
            {field.required && <span className="text-red-500 ml-1">*</span>}
          </Label>
          <Switch
            id={field.id}
            checked={formData[field.id] === true || formData[field.id] === 'true'}
            onCheckedChange={(checked) => handleFieldChange(field.id, checked)}
          />
        </div>
      );

    case 'dropdown':
      return (
        <div key={field.id} className="space-y-2">
          <Label htmlFor={field.id}>
            {field.name}
            {field.required && <span className="text-red-500 ml-1">*</span>}
          </Label>
          <Select value={value} onValueChange={(val) => handleFieldChange(field.id, val)}>
            <SelectTrigger id={field.id} className={hasError ? 'border-red-500' : ''}>
              <SelectValue placeholder={`Select ${field.name.toLowerCase()}`} />
            </SelectTrigger>
            <SelectContent>
              {field.options?.map((option) => (
                <SelectItem key={option} value={option}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {hasError && <p className="text-xs text-red-500">{errors[field.id]}</p>}
        </div>
      );

    case 'long_text':
      return (
        <div key={field.id} className="space-y-2">
          <Label htmlFor={field.id}>
            {field.name}
            {field.required && <span className="text-red-500 ml-1">*</span>}
          </Label>
          <Textarea
            id={field.id}
            value={value}
            onChange={(e) => handleFieldChange(field.id, e.target.value)}
            placeholder={`Enter ${field.name.toLowerCase()}`}
            rows={4}
            className={hasError ? 'border-red-500' : ''}
          />
          {hasError && <p className="text-xs text-red-500">{errors[field.id]}</p>}
        </div>
      );

    case 'beneficiary_table':
      return (
        <BeneficiaryTableInput
          key={field.id}
          id={field.id}
          label={field.name}
          required={field.required}
          value={formData[field.id]}
          error={errors[field.id]}
          onChange={(rows) => handleFieldChange(field.id, rows)}
          idNumber={fieldSettings(field).idNumber}
        />
      );

    case 'fund_table':
      return (
        <FundTableInput
          key={field.id}
          id={field.id}
          label={field.name}
          required={field.required}
          value={formData[field.id]}
          error={errors[field.id]}
          onChange={(holdings) => handleFieldChange(field.id, holdings)}
          units={fieldSettings(field).units}
        />
      );

    case 'file_upload':
      return (
        <div key={field.id} className="space-y-2">
          <Label htmlFor={field.id}>
            {field.name}
            {field.required && <span className="text-red-500 ml-1">*</span>}
          </Label>
          <Input
            id={field.id}
            type="file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                handleFieldChange(field.id, file.name);
              }
            }}
            className={hasError ? 'border-red-500' : ''}
          />
          {hasError && <p className="text-xs text-red-500">{errors[field.id]}</p>}
        </div>
      );

    default:
      // Fallback for unknown types - render as text so they are at least visible
      return (
        <div key={field.id} className="space-y-2">
          <Label htmlFor={field.id}>
            {field.name}
            {field.required && <span className="text-red-500 ml-1">*</span>}
            <span className="ml-2 text-xs text-gray-400 font-normal">(Type: {field.type})</span>
          </Label>
          <Input
            id={field.id}
            value={value}
            onChange={(e) => handleFieldChange(field.id, e.target.value)}
            placeholder={`Enter ${field.name.toLowerCase()}`}
            className={hasError ? 'border-red-500' : ''}
          />
          {hasError && <p className="text-xs text-red-500">{errors[field.id]}</p>}
        </div>
      );
  }
}
