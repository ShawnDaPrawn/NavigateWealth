import { expect, it, vi } from 'vitest';
import { resourcesApi } from '../api';
import { ResourceCategory } from '../types';
import { getCategoryColor, getCategoryIcon } from '../utils';

const get = vi.hoisted(() => vi.fn());
vi.mock('@/utils/api/client', () => ({ api: { get } }));

it('preserves category names with spaces when requesting multiple resource categories', async () => {
  get.mockResolvedValueOnce({ resources: [] });
  await resourcesApi.getAll({
    category: [ResourceCategory.FORMS, ResourceCategory.KNOWLEDGE_BASE],
  });
  expect(get).toHaveBeenLastCalledWith('/resources?category=Forms%2CKnowledge+Base');
});

it('gives each resource category a distinct icon and a recognised badge', () => {
  const categories = Object.values(ResourceCategory);
  expect(new Set(categories.map(getCategoryIcon)).size).toBe(categories.length);
  for (const category of categories) {
    expect(getCategoryColor(category)).not.toBe(getCategoryColor('unknown'));
  }
});
