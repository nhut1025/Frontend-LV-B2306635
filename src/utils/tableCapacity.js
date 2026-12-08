export function getSmallestAdequateTables(tables, partySize) {
  const requiredCapacity = Number(partySize);
  if (!Number.isFinite(requiredCapacity) || requiredCapacity < 1) return [];

  const fittingTables = tables.filter((table) => {
    const capacity = Number(table.capacity);
    return Number.isFinite(capacity) && capacity >= requiredCapacity;
  });
  if (fittingTables.length === 0) return [];

  const smallestCapacity = Math.min(...fittingTables.map((table) => Number(table.capacity)));
  return fittingTables.filter((table) => Number(table.capacity) === smallestCapacity);
}
