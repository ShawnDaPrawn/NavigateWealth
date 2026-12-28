import { defaultFilter } from 'cmdk';
import { matchesTyped } from '../../shared/utils/matchesTyped';

/**
 * The filter for a `Command` that lists people, best match first. An entry's
 * `value` is the person's id, because the list tells its entries apart by it and
 * two people can share a name. Its `keywords` are what the person is found by.
 */
export const findPeople = (_id: string, typed: string, keywords: string[] = []) =>
  matchesTyped(typed, keywords) ? Math.max(defaultFilter(keywords.join(' '), typed), 0.01) : 0;
