/**
 * Market artwork: the two tables it lives in, and nothing else.
 *
 * Whether a run may start and who may draw which picture are decided in the
 * database (`social_artwork_start_run`, `social_artwork_claim`), so two callers
 * at the same moment cannot both do it.
 */
import { getSocialSupabase } from '../social/social-assets-storage.ts';
import type { Artwork, ArtworkRun } from '../social/social-artwork-types.ts';

const RUNS = 'social_artwork_runs';
const ARTWORKS = 'social_artworks';
const SETTINGS = 'social_automation_settings';

const db = () => getSocialSupabase();

function check(what: string, error: { message: string } | null): void {
  if (error) throw new Error(`${what}: ${error.message}`);
}

export async function startRun(
  trigger: ArtworkRun['trigger'],
  requestedBy: string | null,
  everyDays: number,
): Promise<ArtworkRun | null> {
  const { data: id, error } = await db().rpc('social_artwork_start_run', {
    p_trigger: trigger,
    p_requested_by: requestedBy,
    p_every_days: everyDays,
  });
  check('start artwork run', error);
  if (!id) return null;
  const { data, error: readError } = await db().from(RUNS).select('*').eq('id', id).single();
  check('read artwork run', readError);
  return data as ArtworkRun;
}

export async function updateRun(id: string, patch: Partial<ArtworkRun>): Promise<void> {
  const { error } = await db().from(RUNS).update(patch).eq('id', id);
  check('update artwork run', error);
}

export async function recentRuns(limit: number): Promise<ArtworkRun[]> {
  const { data, error } = await db()
    .from(RUNS)
    .select('*')
    .order('started_at', { ascending: false })
    .limit(limit);
  check('read artwork runs', error);
  return (data ?? []) as ArtworkRun[];
}

/** The last runs, and every older one with a draft that nobody has decided on. */
export async function runsToShow(limit: number): Promise<ArtworkRun[]> {
  const [recent, { data, error }] = await Promise.all([
    recentRuns(limit),
    db()
      .from(RUNS)
      .select(`*, ${ARTWORKS}!inner(status)`)
      .eq(`${ARTWORKS}.status`, 'draft')
      .order('started_at', { ascending: false })
      .limit(50),
  ]);
  check('read undecided artwork runs', error);
  const undecided = ((data ?? []) as Array<ArtworkRun & { [ARTWORKS]?: unknown }>).map(
    ({ [ARTWORKS]: _drafts, ...run }) => run as ArtworkRun,
  );
  const shown = new Set(recent.map((run) => run.id));
  return [...recent, ...undecided.filter((run) => !shown.has(run.id))];
}

/** The run that the next one is counted from. */
export async function lastReadyRun(): Promise<ArtworkRun | null> {
  const { data, error } = await db()
    .from(RUNS)
    .select('*')
    .eq('status', 'ready')
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  check('read last artwork run', error);
  return data as ArtworkRun | null;
}

/** What a run wrote, before its pictures are drawn. */
export type NewArtwork = Pick<
  Artwork,
  | 'run_id'
  | 'event_no'
  | 'event_title'
  | 'event_summary'
  | 'sources'
  | 'channel'
  | 'headline'
  | 'support'
  | 'caption'
  | 'alt_text'
  | 'image_brief'
>;

export async function addArtworks(rows: NewArtwork[]): Promise<void> {
  const { error } = await db().from(ARTWORKS).insert(rows);
  check('add artworks', error);
}

/** Take up to `limit` drafts that still need a picture. Each goes to one caller. */
export async function claimArtworks(limit: number): Promise<Artwork[]> {
  const { data, error } = await db().rpc('social_artwork_claim', { p_limit: limit });
  check('claim artworks', error);
  return (data ?? []) as Artwork[];
}

export async function updateArtwork(id: string, patch: Partial<Artwork>): Promise<Artwork | null> {
  const { data, error } = await db()
    .from(ARTWORKS)
    .update(patch)
    .eq('id', id)
    .select('*')
    .maybeSingle();
  check('update artwork', error);
  return data as Artwork | null;
}

/** Change a draft. Null when it is not there, or was decided on already. */
export async function updateDraft(id: string, patch: Partial<Artwork>): Promise<Artwork | null> {
  const { data, error } = await db()
    .from(ARTWORKS)
    .update(patch)
    .eq('id', id)
    .eq('status', 'draft')
    .select('*')
    .maybeSingle();
  check('decide on artwork', error);
  return data as Artwork | null;
}

export async function findArtwork(id: string): Promise<Artwork | null> {
  const { data, error } = await db().from(ARTWORKS).select('*').eq('id', id).maybeSingle();
  check('read artwork', error);
  return data as Artwork | null;
}

export async function artworksOf(runIds: string[]): Promise<Artwork[]> {
  if (runIds.length === 0) return [];
  const { data, error } = await db()
    .from(ARTWORKS)
    .select('*')
    .in('run_id', runIds)
    .order('event_no', { ascending: true })
    .order('channel', { ascending: true });
  check('read artworks', error);
  return (data ?? []) as Artwork[];
}

/** Drafts without a picture that will still be tried. */
export async function countToDraw(): Promise<number> {
  const { count, error } = await db()
    .from(ARTWORKS)
    .select('id', { count: 'exact', head: true })
    .eq('status', 'draft')
    .neq('image_status', 'ready')
    .lt('image_attempts', 3);
  check('count artworks', error);
  return count ?? 0;
}

export async function readSwitch(): Promise<boolean> {
  const { data, error } = await db()
    .from(SETTINGS)
    .select('market_artwork_enabled')
    .eq('id', 'default')
    .maybeSingle();
  check('read artwork switch', error);
  return (data as { market_artwork_enabled?: boolean } | null)?.market_artwork_enabled ?? false;
}

export async function writeSwitch(enabled: boolean, actor: string): Promise<void> {
  const { error } = await db()
    .from(SETTINGS)
    .update({ market_artwork_enabled: enabled, updated_by: actor })
    .eq('id', 'default');
  check('write artwork switch', error);
}
