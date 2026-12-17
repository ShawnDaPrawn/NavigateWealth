import React from 'react';
import type { ProfileData, FamilyMember } from '../types';
import { EmptyState } from '../EmptyState';
import { emptyStateConfigs } from '../emptyStateConfigs';
import { Input } from '../../../ui/input';
import { Label } from '../../../ui/label';
import { Button } from '../../../ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select';
import { Checkbox } from '../../../ui/checkbox';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../../ui/alert-dialog';
import { Plus, Pencil, Trash2, X, Check } from 'lucide-react';
import {
  dependantsLine,
  familyInitials,
  familyMemberLine,
} from '../../../portal/profile/familyView';

const BADGE = 'rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700';

interface FamilySectionProps {
  profileData: ProfileData;
  familyMembersInEditMode: Set<string>;
  familyMemberToDelete: string | null;
  setFamilyMemberToDelete: React.Dispatch<React.SetStateAction<string | null>>;
  addFamilyMember: () => void;
  updateFamilyMember: (id: string, updates: Partial<FamilyMember>) => void;
  saveFamilyMember: (id: string) => void;
  editFamilyMember: (id: string) => void;
  cancelEditFamilyMember: (id: string) => void;
  confirmDeleteFamilyMember: (id: string) => void;
  removeFamilyMember: (id: string) => void;
}

export function FamilySection({
  profileData,
  familyMembersInEditMode,
  familyMemberToDelete,
  setFamilyMemberToDelete,
  addFamilyMember,
  updateFamilyMember,
  saveFamilyMember,
  editFamilyMember,
  cancelEditFamilyMember,
  confirmDeleteFamilyMember,
  removeFamilyMember,
}: FamilySectionProps) {
  return (
    <div className="contents">
      <section aria-labelledby="family-title" className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-col gap-1">
            <h2
              id="family-title"
              className="text-2xl text-gray-900"
              style={{ fontFamily: 'var(--nw-font-serif)' }}
            >
              Family
            </h2>
            {dependantsLine(profileData.familyMembers) && (
              <p className="text-sm text-gray-600">{dependantsLine(profileData.familyMembers)}</p>
            )}
          </div>
          <Button
            onClick={addFamilyMember}
            disabled={familyMembersInEditMode.size > 0}
            className="min-h-[44px] self-start bg-[#6d28d9] hover:bg-[#5b21b6] disabled:cursor-not-allowed disabled:opacity-50 sm:self-auto"
            title={
              familyMembersInEditMode.size > 0
                ? 'Save the family member you are editing first'
                : undefined
            }
          >
            <Plus aria-hidden="true" className="mr-1 h-4 w-4" />
            Add a family member
          </Button>
        </div>
        {profileData.familyMembers.length === 0 ? (
          <div className="rounded-lg border border-gray-200 bg-white">
            <EmptyState
              icon={emptyStateConfigs.family.icon}
              title={emptyStateConfigs.family.title}
              description={emptyStateConfigs.family.description}
              actionLabel={emptyStateConfigs.family.actionLabel}
              onAction={addFamilyMember}
              iconColor={emptyStateConfigs.family.iconColor}
              iconBgColor={emptyStateConfigs.family.iconBgColor}
              buttonColor={emptyStateConfigs.family.buttonColor}
              buttonHoverColor={emptyStateConfigs.family.buttonHoverColor}
            />
          </div>
        ) : (
          <ul className="divide-y divide-gray-100 overflow-hidden rounded-lg border border-gray-200 bg-white">
            {profileData.familyMembers.map((member, index) => {
              const isInEditMode = familyMembersInEditMode.has(member.id);
              const isValid = member.fullName && member.relationship;
              const name = member.fullName || `Family member ${index + 1}`;
              return (
                <li
                  key={member.id}
                  aria-label={name}
                  className={`flex flex-col gap-4 px-4 py-4 sm:px-5 ${isInEditMode ? 'bg-[#faf9ff]' : ''}`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      aria-hidden="true"
                      className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#ede9fe] text-sm font-medium text-[#5b21b6]"
                    >
                      {familyInitials(member.fullName)}
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <p className="font-medium text-gray-900 wrap-anywhere">{name}</p>
                      {!isInEditMode && (
                        <>
                          {familyMemberLine(member) && (
                            <p className="text-sm text-gray-600">{familyMemberLine(member)}</p>
                          )}
                          {(member.isFinanciallyDependent || member.isIncludedInEstatePlanning) && (
                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                              {member.isFinanciallyDependent && (
                                <span className={BADGE}>Depends on you</span>
                              )}
                              {member.isIncludedInEstatePlanning && (
                                <span className={BADGE}>In your estate plan</span>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                    <div className="flex shrink-0 gap-1">
                      {!isInEditMode ? (
                        <>
                          <Button
                            variant="ghost"
                            onClick={() => editFamilyMember(member.id)}
                            aria-label={`Edit ${name}`}
                            className="min-h-[44px] text-[#6d28d9] hover:bg-[#f5f3ff]"
                          >
                            <Pencil aria-hidden="true" className="h-4 w-4 sm:mr-1" />
                            <span className="hidden sm:inline">Edit</span>
                          </Button>
                          <Button
                            variant="ghost"
                            onClick={() => confirmDeleteFamilyMember(member.id)}
                            aria-label={`Remove ${name}`}
                            className="size-[44px] p-0 text-gray-600 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 aria-hidden="true" className="h-4 w-4" />
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </div>
                  {isInEditMode && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <Label htmlFor={`name-${member.id}`}>Full Name *</Label>
                        <Input
                          id={`name-${member.id}`}
                          value={member.fullName}
                          onChange={(e) =>
                            updateFamilyMember(member.id, { fullName: e.target.value })
                          }
                          placeholder="Enter full name"
                          className="mt-1.5 min-h-[44px] border-[#8c8577] bg-white"
                        />
                      </div>
                      <div>
                        <Label htmlFor={`relationship-${member.id}`}>Relationship *</Label>
                        <Select
                          value={member.relationship}
                          onValueChange={(value) =>
                            updateFamilyMember(member.id, { relationship: value })
                          }
                        >
                          <SelectTrigger
                            id={`relationship-${member.id}`}
                            className="mt-1.5 min-h-[44px] border-[#8c8577] bg-white"
                          >
                            <SelectValue placeholder="Select relationship" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="spouse">Spouse</SelectItem>
                            <SelectItem value="child">Child</SelectItem>
                            <SelectItem value="parent">Parent</SelectItem>
                            <SelectItem value="sibling">Sibling</SelectItem>
                            <SelectItem value="other">Other</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label htmlFor={`dob-${member.id}`}>Date of Birth</Label>
                        <Input
                          id={`dob-${member.id}`}
                          type="date"
                          value={member.dateOfBirth}
                          onChange={(e) =>
                            updateFamilyMember(member.id, { dateOfBirth: e.target.value })
                          }
                          className="mt-1.5 min-h-[44px] border-[#8c8577] bg-white"
                        />
                      </div>
                      <div>
                        <Label htmlFor={`gender-${member.id}`}>Gender</Label>
                        <Select
                          value={member.gender}
                          onValueChange={(value) =>
                            updateFamilyMember(member.id, { gender: value })
                          }
                        >
                          <SelectTrigger
                            id={`gender-${member.id}`}
                            className="mt-1.5 min-h-[44px] border-[#8c8577] bg-white"
                          >
                            <SelectValue placeholder="Select gender" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="male">Male</SelectItem>
                            <SelectItem value="female">Female</SelectItem>
                            <SelectItem value="other">Other</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label htmlFor={`id-${member.id}`}>ID/Passport Number</Label>
                        <Input
                          id={`id-${member.id}`}
                          value={member.idPassportNumber}
                          onChange={(e) =>
                            updateFamilyMember(member.id, { idPassportNumber: e.target.value })
                          }
                          placeholder="Enter ID or passport number"
                          className="mt-1.5 min-h-[44px] border-[#8c8577] bg-white"
                        />
                      </div>
                      <div className="sm:col-span-2 flex min-h-[44px] items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3">
                        <Checkbox
                          id={`dependent-${member.id}`}
                          checked={member.isFinanciallyDependent}
                          onCheckedChange={(checked) =>
                            updateFamilyMember(member.id, {
                              isFinanciallyDependent: checked as boolean,
                            })
                          }
                        />
                        <Label
                          htmlFor={`dependent-${member.id}`}
                          className="flex min-h-[44px] flex-1 cursor-pointer items-center text-sm"
                        >
                          Financially dependent
                        </Label>
                      </div>
                      <div className="flex justify-end gap-2 sm:col-span-2">
                        <Button
                          variant="outline"
                          onClick={() => cancelEditFamilyMember(member.id)}
                          className="min-h-[44px] border-gray-300 text-gray-700 hover:bg-gray-50"
                        >
                          <X aria-hidden="true" className="mr-1 h-4 w-4" />
                          Cancel
                        </Button>
                        <Button
                          onClick={() => saveFamilyMember(member.id)}
                          disabled={!isValid}
                          className="min-h-[44px] bg-[#6d28d9] text-white hover:bg-[#5b21b6] disabled:bg-gray-300 disabled:text-gray-600"
                        >
                          <Check aria-hidden="true" className="mr-1 h-4 w-4" />
                          Save
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <AlertDialog
        open={familyMemberToDelete !== null}
        onOpenChange={() => setFamilyMemberToDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Family Member</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this family member? This action cannot be undone and
              all information about this family member will be permanently removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setFamilyMemberToDelete(null)}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => familyMemberToDelete && removeFamilyMember(familyMemberToDelete)}
              className="bg-red-600 hover:bg-red-700"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
