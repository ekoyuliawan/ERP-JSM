/**
 * Matches the element that writes exactly this amount, whose sen is a faded span of its own
 * (Amount).
 */
export const amountText = (amount: string) => (_: string, element: Element | null) =>
  element?.textContent === amount;
