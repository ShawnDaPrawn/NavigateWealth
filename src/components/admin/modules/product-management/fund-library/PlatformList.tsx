/**
 * Adding a product provider's fund list: choose the platform and its Excel or
 * CSV file, settle what is not certain, choose the funds to add, and save.
 * Nothing is saved before that. A fund already in the library is matched by
 * ISIN, so a fund on two platforms is never listed twice.
 *
 * See docs/architecture/fund-library.md, "Platforms".
 */
import { useMemo, useRef, useState } from 'react';

import { fundNameKey } from '@/shared/funds/fund';
import {
  comparePlatformList,
  isPlatformName,
  libraryName,
  type ListedFund,
  type PlatformAnswer,
  type PlatformImport,
  type PlatformList as FileList,
} from '@/shared/funds/platforms';
import { Input } from '../../../../ui/input';
import { DsButton, ErrorState, Notice, PageHeader, useBreadcrumbTrail } from '../../../layout/page';
import { useCurrentUserPermissions } from '../../personnel';
import { useProviders } from '../hooks/useProviders';
import { BackLink } from './BackLink';
import { PLATFORM_FILE_TYPES, readPlatformFile } from './platformFile';
import { AlikeFunds, GoneFunds, NewFunds, type AlikeChoice } from './PlatformSections';
import { Refusals } from './Refusals';
import { useFundLibrary } from './useFundLibrary';
import { useFundPlatforms } from './useFundPlatforms';

const fundsText = (n: number) => `${n} ${n === 1 ? 'fund' : 'funds'}`;
/** A file this long is a whole range, not a few refused lines to read one by one. */
const REFUSED_SHOWN = 20;

const asClass = ({ isin, shareClass, annualCost }: ListedFund) => ({
  isin,
  shareClass,
  annualCost,
});

function answerText(answer: PlatformAnswer, platform: string): string {
  return [
    answer.added > 0 && `${fundsText(answer.added)} added.`,
    answer.linked > 0 && `${fundsText(answer.linked)} matched on ${platform}.`,
    answer.removed > 0 && `${fundsText(answer.removed)} no longer on ${platform}.`,
    answer.offWebsite.length > 0 && `Off the website: ${answer.offWebsite.join(', ')}.`,
  ]
    .filter(Boolean)
    .join(' ');
}

export function PlatformList({ onBack }: { onBack: () => void }) {
  useBreadcrumbTrail([
    { label: 'Fund library', onClick: onBack },
    { label: 'Add a platform list' },
  ]);
  const { isSuperAdmin } = useCurrentUserPermissions();
  const library = useFundLibrary();
  const { links, isLoading: linksLoading, error: linksError, save } = useFundPlatforms();
  const { providers } = useProviders();
  const picker = useRef<HTMLInputElement>(null);

  const [platformText, setPlatformText] = useState('');
  const [file, setFile] = useState<{ name: string; list: FileList } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [alikeChoices, setAlikeChoices] = useState<ReadonlyMap<string, AlikeChoice>>(new Map());
  const [chosen, setChosen] = useState<ReadonlyMap<string, ListedFund>>(new Map());
  const [search, setSearch] = useState('');
  const [answer, setAnswer] = useState<{ text: string; result: PlatformAnswer } | null>(null);

  const names = useMemo(
    () =>
      [...new Set([...links.map((l) => l.platform), ...providers.map((p) => p.name.trim())])].sort(
        (a, b) => a.localeCompare(b),
      ),
    [links, providers],
  );
  // One platform, one spelling: "allan gray" is the Allan Gray already known.
  const typed = platformText.trim();
  const platform = names.find((n) => n.toLowerCase() === typed.toLowerCase()) ?? typed;

  const compared = useMemo(
    () =>
      file
        ? comparePlatformList(
            file.list.funds,
            platform,
            library.funds,
            links,
            file.list.refused.flatMap((line) => line.isin ?? []),
          )
        : null,
    [file, platform, library.funds, links],
  );
  const shownFresh = useMemo(() => {
    const words = fundNameKey(search).split(' ').filter(Boolean);
    return (compared?.fresh ?? []).filter(({ classes }) => {
      const hay = fundNameKey(classes.map((c) => `${c.name} ${c.manager} ${c.isin}`).join(' '));
      return words.every((word) => hay.includes(word));
    });
  }, [compared, search]);

  const loading = library.isLoading || linksLoading;
  const loadError = library.error ?? linksError;
  if (loadError) {
    return (
      <ErrorState
        title="Unable to load the fund library"
        onRetry={() => void library.refetch()}
        details={(loadError as Error).message}
      />
    );
  }

  const open = async (picked: File | undefined) => {
    if (!picked) return;
    setFileError(null);
    setAnswer(null);
    save.reset();
    setAlikeChoices(new Map());
    setChosen(new Map());
    try {
      setFile({ name: picked.name, list: await readPlatformFile(picked) });
    } catch (error) {
      setFile(null);
      setFileError((error as Error).message);
    }
  };

  const request = (): PlatformImport | null => {
    if (!compared || !isPlatformName(platform)) return null;
    const same = compared.alike.filter((a) => alikeChoices.get(a.key) === 'same');
    const separate = compared.alike.filter((a) => alikeChoices.get(a.key) === 'separate');
    return {
      platform,
      links: [
        ...compared.known.map(({ listed, fund }) => ({ ...asClass(listed), fundId: fund.id })),
        ...same.flatMap(({ classes, fund }) =>
          classes.map((listed) => ({ ...asClass(listed), fundId: fund.id })),
        ),
      ],
      add: [
        ...compared.fresh.flatMap(({ key, classes }) => {
          const listed = chosen.get(key);
          return listed
            ? [
                {
                  ...listed,
                  name: libraryName(listed),
                  others: classes.filter((c) => c.isin !== listed.isin).map(asClass),
                },
              ]
            : [];
        }),
        // Told apart from its lookalike by the name as listed, class included.
        ...separate.map(({ classes: [first, ...others] }) => ({
          ...first,
          others: others.map(asClass),
        })),
      ],
      remove: compared.gone.map(({ link }) => link.isin),
    };
  };
  const ready = request();
  const adding = ready?.add.length ?? 0;
  const undecided = (compared?.alike ?? []).filter((a) => !alikeChoices.has(a.key)).length;
  const nothing = !ready || ready.links.length + adding + ready.remove.length === 0;

  const submit = async () => {
    if (!ready) return;
    try {
      const result = await save.mutateAsync(ready);
      setAnswer({ text: answerText(result, platform), result });
      setFile(null);
      setChosen(new Map());
      setSearch('');
    } catch {
      // Shown from `save.error`; the choices stay for another try.
    }
  };

  const counts: Array<[number, string]> = compared
    ? [
        [compared.known.length, 'already in the library'],
        [compared.fresh.length, 'not in the library'],
        [compared.alike.length, 'look like another share class'],
        [compared.gone.length, `no longer on ${platform || 'the platform'}`],
      ]
    : [];

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <BackLink label="Fund library" onClick={onBack} />
        <PageHeader
          title="Add a platform list"
          description={file ? `${file.name}, ${fundsText(file.list.funds.length)}` : undefined}
          actions={
            compared &&
            isSuperAdmin && (
              <DsButton
                variant="primary"
                disabled={nothing || save.isPending}
                onClick={() => void submit()}
              >
                {save.isPending ? 'Saving' : adding > 0 ? `Save and add ${adding}` : 'Save'}
              </DsButton>
            )
          }
        />
      </div>

      {fileError && <Notice kind="error" title={fileError} />}
      {save.error && <Notice kind="error" title={(save.error as Error).message} />}
      {answer?.text && <Notice title={answer.text} />}
      {answer && (
        <Refusals
          title="Not saved"
          refused={answer.result.refused.map((r, i) => ({
            key: `${r.isin}-${i}`,
            what: r.fund || r.isin || 'A line',
            reason: r.reason,
          }))}
        />
      )}

      {/* While a save runs, a change would be neither in it nor kept after it. */}
      <fieldset disabled={save.isPending} className="min-w-0 space-y-5">
        {isSuperAdmin ? (
          <section className="ds-card flex flex-col gap-3 p-4 md:flex-row md:items-end md:p-5">
            <label className="flex flex-col gap-1 text-sm font-medium text-nw-ink md:w-72">
              Platform
              <Input
                className="h-11 md:h-10"
                list="fund-platforms"
                value={platformText}
                onChange={(e) => setPlatformText(e.target.value)}
              />
              <datalist id="fund-platforms">
                {names.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </label>
            <input
              ref={picker}
              type="file"
              className="sr-only"
              tabIndex={-1}
              aria-label="Fund list file"
              accept={PLATFORM_FILE_TYPES}
              onChange={(e) => {
                void open(e.target.files?.[0]);
                // So the same file can be chosen again after it is corrected.
                e.target.value = '';
              }}
            />
            <DsButton
              className="max-md:h-11"
              disabled={loading || !isPlatformName(platform)}
              onClick={() => picker.current?.click()}
            >
              {file ? 'Choose another file' : 'Choose Excel or CSV file'}
            </DsButton>
          </section>
        ) : (
          <Notice title="Only a super admin can add a platform list." />
        )}

        {compared && file && (
          <>
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {counts.map(([n, label]) => (
                <div key={label} className="ds-card flex flex-col-reverse justify-end px-4 py-3">
                  <dt className="ds-meta">{label}</dt>
                  <dd className="text-2xl tabular-nums text-nw-ink">{n}</dd>
                </div>
              ))}
            </dl>
            {undecided > 0 && (
              <Notice
                title={`${fundsText(undecided)} still to decide. Saving now leaves ${undecided === 1 ? 'it' : 'them'} out.`}
              />
            )}
            <AlikeFunds
              alike={compared.alike}
              choices={alikeChoices}
              onChoose={(key, choice) =>
                setAlikeChoices((current) => new Map(current).set(key, choice))
              }
            />
            <GoneFunds gone={compared.gone} platform={platform} />
            <Refusals
              title={`${file.list.refused.length === 1 ? '1 line' : `${file.list.refused.length} lines`} left out`}
              refused={file.list.refused.slice(0, REFUSED_SHOWN).map((r) => ({
                key: `${r.line}-${r.fund}`,
                what: `Line ${r.line}, ${r.fund}`,
                reason: r.reason,
              }))}
            />
            <NewFunds
              fresh={shownFresh}
              total={compared.fresh.length}
              chosen={chosen}
              search={search}
              onSearch={setSearch}
              onChooseAll={() =>
                setChosen((current) => {
                  const next = new Map(current);
                  for (const { key, classes } of shownFresh) {
                    if (!next.has(key)) next.set(key, classes[0]);
                  }
                  return next;
                })
              }
              onChoose={(key, listed) =>
                setChosen((current) => {
                  const next = new Map(current);
                  if (listed) next.set(key, listed);
                  else next.delete(key);
                  return next;
                })
              }
            />
          </>
        )}
      </fieldset>
    </div>
  );
}
