import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { BookOpen, Plus } from 'lucide-react';
import type { ManualRecord } from '../../../../../shared/operating-manual';
import { useDebouncedValue } from '../../../../../shared/hooks/useDebouncedValue';
import { Skeleton } from '../../../../ui/skeleton';
import {
  DsButton,
  DsCard,
  DsCardBody,
  DsMeta,
  DsPill,
  DsSection,
  DsState,
  ErrorState,
  Notice,
} from '../../../layout/page';
import { BackLink } from '../../../layout/page/FilterControls';
import { useOperatingManual } from '../hooks/useOperatingManual';
import { ManualEditor } from './ManualEditor';

const visibility = {
  draft: ['Draft', 'info'],
  published: ['Published', 'ok'],
  suspended: ['Suspended', 'warn'],
} as const;

function Status({ skill }: { skill: ManualRecord }) {
  const [label, tone] = visibility[skill.state];
  return (
    <DsPill tone={tone}>
      {label} · v{skill.version}
    </DsPill>
  );
}

export function SkillsLibrary() {
  const [params, setParams] = useSearchParams();
  const raw = params.get('skill') ?? '';
  const id =
    raw === 'new' || /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(raw) ? raw : null;
  const [editId, setEditId] = useState<string>();
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const query = useDebouncedValue(search.trim(), 300);
  const { page, record } = useOperatingManual(query, offset, id);
  const open = (next?: string) =>
    setParams((prev) => {
      const url = new URLSearchParams(prev);
      if (next) url.set('skill', next);
      else url.delete('skill');
      return url;
    });
  const back = <BackLink label="Back to skills" onClick={() => open()} />;
  const loading = <Skeleton className="h-32 w-full" aria-label="Loading skills" />;
  const failure = page.isError ? page : record.isError ? record : null;
  const problem = failure && (
    <ErrorState title="Unable to open skills" onRetry={() => void failure.refetch()} />
  );
  if (id) {
    if (problem || !page.data || (id !== 'new' && !record.data))
      return (
        <div className="grid gap-4">
          {back}
          {problem || loading}
        </div>
      );
    const skill = record.data;
    const editing = page.data.canManage && (skill?.state !== 'published' || editId === id);
    return (
      <div className="grid min-w-0 gap-4">
        {back}
        {skill && (
          <DsSection
            title={<span className="[overflow-wrap:anywhere]">{skill.title}</span>}
            actions={
              <>
                <Status skill={skill} />
                {page.data.canManage && !editing && (
                  <DsButton onClick={() => setEditId(id)}>Edit skill</DsButton>
                )}
              </>
            }
          >
            <DsMeta className="[overflow-wrap:anywhere]">{skill.category}</DsMeta>
          </DsSection>
        )}
        {editing ? (
          <ManualEditor key={id} record={skill} close={() => open()} />
        ) : skill ? (
          <DsCard>
            <DsCardBody className="grid gap-4 whitespace-pre-wrap [overflow-wrap:anywhere]">
              <p>{skill.whenToUse}</p>
              {skill.requirements && (
                <DsSection title="Before you start">{skill.requirements}</DsSection>
              )}
              <DsSection title="Steps">
                <ol className="list-decimal space-y-2 pl-6">
                  {skill.steps.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </DsSection>
              {skill.stopWhen && (
                <Notice kind="attention" title="Stop when">
                  {skill.stopWhen}
                </Notice>
              )}
              <DsSection title="Completion criteria">{skill.completion}</DsSection>
            </DsCardBody>
          </DsCard>
        ) : (
          <DsState title="Only super admins can create skills" />
        )}
      </div>
    );
  }
  return (
    <div className="grid min-w-0 gap-4">
      <div className="ds-toolbar">
        <input
          type="search"
          value={search}
          maxLength={120}
          aria-label="Search skills"
          placeholder="Search the operating manual"
          className="ds-input sm:grow"
          onChange={(e) => {
            setSearch(e.target.value);
            setOffset(0);
          }}
        />
        {page.data?.canManage && (
          <DsButton variant="primary" onClick={() => open('new')}>
            <Plus aria-hidden="true" />
            New skill
          </DsButton>
        )}
      </div>
      {problem ||
        (!page.data ? (
          loading
        ) : (
          <DsCard className="divide-y divide-nw-line">
            {!page.data.items.length && (
              <DsState
                icon={<BookOpen />}
                title={query || offset ? 'No matching skills' : 'No skills yet'}
              >
                {query || offset
                  ? 'Try another search.'
                  : page.data.canManage
                    ? 'Create the first procedure for your team.'
                    : 'Published procedures will appear here.'}
              </DsState>
            )}
            {page.data.items.map((skill) => (
              <button
                type="button"
                key={skill.id}
                onClick={() => {
                  setEditId(undefined);
                  open(skill.id);
                }}
                className="flex w-full flex-wrap items-center justify-between gap-3 p-4 text-left hover:bg-nw-bg"
              >
                <span className="grid min-w-0 gap-1 [overflow-wrap:anywhere]">
                  <strong>{skill.title}</strong>
                  <DsMeta>
                    {skill.category || 'Uncategorised'} · {skill.steps.length}{' '}
                    {skill.steps.length === 1 ? 'step' : 'steps'}
                  </DsMeta>
                </span>
                <Status skill={skill} />
              </button>
            ))}
          </DsCard>
        ))}
      {(offset > 0 || page.data?.more) && (
        <div className="ds-toolbar">
          <DsButton disabled={!offset} onClick={() => setOffset(offset - 20)}>
            Previous
          </DsButton>
          <DsMeta>Page {offset / 20 + 1}</DsMeta>
          <DsButton disabled={!page.data?.more} onClick={() => setOffset(offset + 20)}>
            Next
          </DsButton>
        </div>
      )}
    </div>
  );
}
