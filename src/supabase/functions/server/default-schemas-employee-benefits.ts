/**
 * Default product schemas for employee benefits: the group schemes a client
 * belongs to through an employer. Part of `DEFAULT_SCHEMAS`, kept apart for the
 * file-length limit.
 */

export const EMPLOYEE_BENEFITS_SCHEMAS: Record<string, unknown> = {
  employee_benefits: {
    fields: [
      { id: 'eb_1', name: 'Policy Number', type: 'text', required: true },
      {
        id: 'eb_inception',
        name: 'Date of Inception',
        type: 'date',
        required: false,
        keyId: 'eb_date_of_inception',
      },
      { id: 'eb_2', name: 'Employer', type: 'text', required: true },
      {
        id: 'eb_3',
        name: 'Benefit Type',
        type: 'dropdown',
        required: true,
        options: [
          'Group Life',
          'Group Disability',
          'Group Income Protection',
          'Pension Fund',
          'Provident Fund',
        ],
      },
      {
        id: 'eb_4',
        name: 'Cover Amount',
        type: 'currency',
        required: false,
        keyId: 'eb_group_life_cover',
      },
      {
        id: 'eb_5',
        name: 'Monthly Contribution',
        type: 'currency',
        required: false,
        keyId: 'eb_monthly_premium',
      },
      { id: 'eb_6', name: 'Notes', type: 'long_text', required: false },
    ],
  },
  employee_benefits_risk: {
    fields: [
      { id: 'eb_risk_1', name: 'Policy Number', type: 'text', required: true },
      {
        id: 'eb_risk_inception',
        name: 'Date of Inception',
        type: 'date',
        required: false,
        keyId: 'eb_risk_date_of_inception',
      },
      { id: 'eb_risk_2', name: 'Employer', type: 'text', required: true },
      {
        id: 'eb_risk_3',
        name: 'Benefit Type',
        type: 'dropdown',
        required: true,
        options: ['Group Life', 'Group Disability', 'Group Income Protection', 'Funeral Cover'],
        keyId: 'risk_product_type',
      }, // Maybe map to a risk key or EB key?
      {
        id: 'eb_risk_4',
        name: 'Life Cover',
        type: 'currency',
        required: false,
        keyId: 'eb_group_life_cover',
      },
      {
        id: 'eb_risk_5',
        name: 'Disability Cover',
        type: 'currency',
        required: false,
        keyId: 'eb_group_disability',
      },
      {
        id: 'eb_risk_6',
        name: 'Income Protection',
        type: 'currency',
        required: false,
        keyId: 'eb_group_ip_monthly',
      },
      {
        id: 'eb_risk_7',
        name: 'Monthly Premium',
        type: 'currency',
        required: false,
        keyId: 'eb_risk_monthly_premium',
      },
      {
        id: 'eb_risk_beneficiaries',
        name: 'Beneficiaries',
        type: 'beneficiary_table',
        required: false,
      },
      { id: 'eb_risk_8', name: 'Notes', type: 'long_text', required: false },
    ],
  },
  employee_benefits_retirement: {
    fields: [
      { id: 'eb_ret_1', name: 'Policy Number', type: 'text', required: true },
      {
        id: 'eb_ret_inception',
        name: 'Date of Inception',
        type: 'date',
        required: false,
        keyId: 'eb_retirement_date_of_inception',
      },
      { id: 'eb_ret_2', name: 'Employer', type: 'text', required: true },
      {
        id: 'eb_ret_3',
        name: 'Fund Type',
        type: 'dropdown',
        required: true,
        options: ['Pension Fund', 'Provident Fund', 'Umbrella Fund'],
      },
      {
        id: 'eb_ret_4',
        name: 'Fund Value',
        type: 'currency',
        required: false,
        keyId: 'eb_pension_fund_value',
      }, // Or Provident, depending on type, but default schema picks one
      {
        id: 'eb_ret_5',
        name: 'Employee Contribution',
        type: 'currency',
        required: false,
        keyId: 'eb_retirement_contribution_employee',
      },
      {
        id: 'eb_ret_6',
        name: 'Employer Contribution',
        type: 'currency',
        required: false,
        keyId: 'eb_retirement_contribution_employer',
      },
      {
        id: 'eb_ret_beneficiaries',
        name: 'Beneficiaries',
        type: 'beneficiary_table',
        required: false,
      },
      { id: 'eb_ret_funds', name: 'Funds', type: 'fund_table', required: false },
      { id: 'eb_ret_7', name: 'Notes', type: 'long_text', required: false },
    ],
  },
};
