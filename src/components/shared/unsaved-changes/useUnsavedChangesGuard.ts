import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBlocker, useBeforeUnload } from 'react-router';
import type { Blocker, BlockerFunction } from 'react-router';
import type { UnsavedChangesGuardOptions } from './types';

const DEFAULT_MESSAGE = 'You have unsaved changes. Would you like to save before leaving?';

const NONE: readonly string[] = [];

type Move = Parameters<BlockerFunction>[0];

/** What waits for the answer. `answered` are those who were asked before on the same way. */
interface Question {
  leave: (answered: readonly Guard[]) => void;
  stay?: () => void;
  answered: readonly Guard[];
}

interface Guard {
  blocks: (move: Move) => boolean;
  ask: (question: Question) => void;
}

/**
 * All guards on the page. The router asks only the one that came last, so each of them
 * answers for all: with an email's wording open in front of a half-written message, the
 * untouched wording let the message go without a question.
 */
const guards = new Set<Guard>();

/** Who has let the action go on that is running at this moment. */
let onTheirWay: readonly Guard[] = [];

/** The next to ask: what stands in front comes first, and nobody is asked twice. */
const nextToAsk = (move: Move, answered: readonly Guard[]) =>
  [...guards].reverse().find((guard) => !answered.includes(guard) && guard.blocks(move));

/** Lets each guard with something to lose ask, one after the other, and then goes. */
function askInTurn(
  move: Move,
  blocker: Extract<Blocker, { state: 'blocked' }>,
  answered: readonly Guard[],
) {
  const guard = nextToAsk(move, answered);
  if (!guard) {
    blocker.proceed();
    return;
  }
  guard.ask({
    leave: (now) => askInTurn(move, blocker, now),
    stay: () => blocker.reset(),
    answered,
  });
}

/** The query string without the parameters a page keeps for its own views. */
function searchWithout(search: string, params: readonly string[]): string {
  const rest = new URLSearchParams(search);
  params.forEach((param) => rest.delete(param));
  return rest.toString();
}

const moduleOf = (search: string) => new URLSearchParams(search).get('module') ?? '';

export function useUnsavedChangesGuard({
  isDirty,
  onSave,
  onDiscard,
  enabled = true,
  message = DEFAULT_MESSAGE,
  ownParams = NONE,
  lastsWithModule = false,
}: UnsavedChangesGuardOptions) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const questionRef = useRef<Question | null>(null);
  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;

  const shouldBlockNavigation = enabled && isDirty;

  useBeforeUnload(
    useCallback(
      (event) => {
        if (shouldBlockNavigation) {
          event.preventDefault();
        }
      },
      [shouldBlockNavigation],
    ),
  );

  const guard = useMemo<Guard>(
    () => ({
      blocks: ({ currentLocation, nextLocation }) => {
        if (!enabled || !isDirtyRef.current) return false;
        const place = (search: string) =>
          lastsWithModule ? moduleOf(search) : searchWithout(search, ownParams);
        return (
          currentLocation.pathname !== nextLocation.pathname ||
          place(currentLocation.search) !== place(nextLocation.search) ||
          currentLocation.hash !== nextLocation.hash
        );
      },
      ask: (question) => {
        questionRef.current = question;
        setDialogOpen(true);
      },
    }),
    [enabled, ownParams, lastsWithModule],
  );
  useEffect(() => {
    guards.add(guard);
    return () => void guards.delete(guard);
  }, [guard]);

  const wayRef = useRef<{ move: Move; answered: readonly Guard[] } | null>(null);
  const blocker = useBlocker(
    useCallback<BlockerFunction>((move) => {
      wayRef.current = { move, answered: onTheirWay };
      return nextToAsk(move, onTheirWay) !== undefined;
    }, []),
  );
  // The router makes a new blocker for each attempt to leave. Its state alone can read
  // "blocked" twice in a row, and the second attempt then went unasked.
  useEffect(() => {
    const way = wayRef.current;
    if (blocker.state === 'blocked' && way) askInTurn(way.move, blocker, way.answered);
  }, [blocker]);

  /** Closes the question and gives back what was waiting for the answer. */
  const takeQuestion = useCallback(() => {
    const question = questionRef.current;
    questionRef.current = null;
    setDialogOpen(false);
    return question;
  }, []);

  const goOn = useCallback(() => {
    const question = takeQuestion();
    if (!question) return;
    onTheirWay = [...question.answered, guard];
    try {
      question.leave(onTheirWay);
    } finally {
      onTheirWay = [];
    }
  }, [guard, takeQuestion]);

  /**
   * The person has answered (saved, or chose to discard), so nothing is
   * unsaved any more. `isDirty` only says so after the next render, and the
   * action they were waiting for runs before that. It usually passes through
   * another check on its way (the registry in `useUrlState`, the router
   * blocker), which read the old value and asked the same question again:
   * the dialog stayed open after "Save & Leave" and after "Discard Changes".
   * The next render sets the ref from `isDirty` again either way.
   */
  const markResolved = useCallback(() => {
    isDirtyRef.current = false;
  }, []);

  const tryAction = useCallback(
    (action: () => void) => {
      if (!enabled || !isDirtyRef.current) {
        action();
        return;
      }
      guard.ask({ leave: () => action(), answered: onTheirWay });
    },
    [enabled, guard],
  );

  const handleStay = useCallback(() => {
    takeQuestion()?.stay?.();
  }, [takeQuestion]);

  const handleDiscard = useCallback(() => {
    onDiscard?.();
    markResolved();
    goOn();
  }, [goOn, markResolved, onDiscard]);

  const handleSaveAndLeave = useCallback(async () => {
    if (!onSave) return;
    setIsSaving(true);
    try {
      const saved = await onSave();
      if (!saved) {
        handleStay();
        return;
      }
      markResolved();
      goOn();
    } finally {
      setIsSaving(false);
    }
  }, [goOn, handleStay, markResolved, onSave]);

  return {
    dialogProps: {
      open: dialogOpen,
      message,
      isSaving,
      onStay: handleStay,
      onDiscard: handleDiscard,
      onSaveAndLeave: onSave && handleSaveAndLeave,
    },
    tryAction,
    markResolved,
  };
}
