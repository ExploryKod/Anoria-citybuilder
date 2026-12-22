/**
 * Which of a month's service bills a house pays. A house pays its bills in the order it received them, while its money
 * covers each one; the first bill it cannot pay cuts off the rest of its services for the month. A bill with no share to
 * pay (a fully subsidised service) is always paid: it costs the house nothing.
 *
 * @param {Array<{ houseId: string, amount: number }>} bills in the order they were received; amount is what the house pays (TTC)
 * @param {(houseId: string) => number} fundsOf what the house has to pay with before this month's services
 * @returns {boolean[]} whether each bill is paid
 */
export function payableServiceBills(bills, fundsOf) {
  // Compared in whole centimes: a sum of euros with decimals is not exact (0.1 + 0.2), and a house would be refused a bill its money covers to the centime.
  const toCentimes = (euros) => Math.round(euros * 100);
  const spent = new Map();
  const cutOff = new Set();
  return bills.map((bill) => {
    if (cutOff.has(bill.houseId)) return false;
    if (bill.amount <= 0) return true;
    const available = toCentimes(fundsOf(bill.houseId)) - (spent.get(bill.houseId) ?? 0);
    if (toCentimes(bill.amount) > available) {
      cutOff.add(bill.houseId);
      return false;
    }
    spent.set(bill.houseId, (spent.get(bill.houseId) ?? 0) + toCentimes(bill.amount));
    return true;
  });
}
