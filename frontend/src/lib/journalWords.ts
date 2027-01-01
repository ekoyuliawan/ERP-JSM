/**
 * A journal's description beside the column of its number: without `number`, which is said there,
 * so the name of its party has the room (#712, #775).
 */
export const withoutNumber = (description: string, number: string | undefined) =>
  description
    .split(' ')
    .filter((word) => word !== number)
    .join(' ');
