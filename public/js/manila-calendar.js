export const nextManilaDay = () => new Date(
  Date.now() + 8 * 3600000 + 86400000
).toISOString().slice(0,10);
