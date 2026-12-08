import client from './client';

export const recommendationTrainingApi = {
  getStatus: () => client.get('/recommendation-training/status'),
  runNow: () => client.post('/recommendation-training/run'),
};
