export function buildCompactRecommendations(contentBased, itemKnn, popular) {
  return [
    ...contentBased.slice(0, 2),
    ...itemKnn.slice(0, 2),
    ...popular.slice(0, 2),
    ...contentBased.slice(2),
    ...itemKnn.slice(2),
    ...popular.slice(2),
  ].slice(0, 6);
}
