import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCompactRecommendations } from '../src/utils/recommendations.js';

test('compact recommendations reserve room for each model before filling remaining slots', () => {
  const contentBased = Array.from({ length: 8 }, (_, id) => ({
    dish_id: id + 1,
    model_name: 'content_based',
  }));
  const itemKnn = Array.from({ length: 8 }, (_, id) => ({
    dish_id: id + 20,
    model_name: 'item_knn',
  }));
  const popular = Array.from({ length: 8 }, (_, id) => ({
    dish_id: id + 40,
    model_name: 'popularity',
  }));

  const result = buildCompactRecommendations(contentBased, itemKnn, popular);

  assert.deepEqual(
    result.map((dish) => dish.model_name),
    [
      'content_based',
      'content_based',
      'item_knn',
      'item_knn',
      'popularity',
      'popularity',
    ]
  );
});

test('fills compact recommendations from other models when one has fewer results', () => {
  const result = buildCompactRecommendations(
    [{ dish_id: 1, model_name: 'content_based' }],
    [],
    Array.from({ length: 8 }, (_, id) => ({
      dish_id: id + 20,
      model_name: 'popularity',
    }))
  );

  assert.equal(result.length, 6);
  assert.deepEqual(result.map((dish) => dish.model_name), [
    'content_based',
    'popularity',
    'popularity',
    'popularity',
    'popularity',
    'popularity',
  ]);
});
