import client from './client';

export const recommendationsApi = {
  list: (params) => client.get('/recommendations', { params }),
  mine: (params) => client.get('/recommendations/me', { params }),
  forDish: (dishId, params) => client.get(`/recommendations/dishes/${dishId}`, { params }),
  forDishes: (dishIds, params) => {
    const [dishId, ...additionalDishIds] = dishIds;
    return client.get(`/recommendations/dishes/${dishId}`, {
      params: {
        ...params,
        ...(additionalDishIds.length > 0
          ? { seed_dish_ids: additionalDishIds.join(',') }
          : {}),
      },
    });
  },
};
