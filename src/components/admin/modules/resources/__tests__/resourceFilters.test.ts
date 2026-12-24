import { expect, it, vi } from 'vitest';
import { resourcesApi, trainingApi } from '../api';
import { ResourceCategory, ResourceType, TrainingDifficulty } from '../types';
import { getCategoryColor, getCategoryIcon, getDifficultyColor } from '../utils';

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

it('uses the training difficulty returned by the API for the matching badge and next filter', async () => {
  get.mockResolvedValueOnce([{ type: 'video', difficulty: 'Beginner' }]).mockResolvedValueOnce([]);
  const [lesson] = await trainingApi.getAll({ category: ResourceCategory.TRAINING });
  expect(lesson.type).toBe(ResourceType.VIDEO.toLowerCase());
  expect(lesson.difficulty).toBe(TrainingDifficulty.BEGINNER);
  expect(getDifficultyColor(lesson.difficulty)).toContain('green');
  await trainingApi.getAll({ type: lesson.type, difficulty: lesson.difficulty });
  expect(get).toHaveBeenLastCalledWith('/resources/training?type=video&difficulty=Beginner');
});
