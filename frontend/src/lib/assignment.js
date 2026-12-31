import { tx, tmap } from '../i18n.jsx';
// Seat assignment style of a zone (from the API: zone.kind, zone.assignment)
//   standing                  -> standing zone, choose a quantity
//   seated + pick             -> customers pick seats on the map
//   seated + random           -> choose a quantity, seats drawn at random once payment succeeds
//   seated + payment_order    -> choose a quantity, whoever pays first gets better seats
export const byQuantity = (z) => z.kind === 'standing' || (z.assignment != null && z.assignment !== 'pick');

// Short label next to a tier name; payment order is only explained while buying (quantityHint)
export const ASSIGNMENT_SHORT = tmap({
  random: 'ghế ngẫu nhiên',
});

export function quantityHint(z, free) {
  if (z.kind === 'standing') return tx('Khu đứng: bạn chọn số lượng vé, hệ thống tự xếp chỗ gần sân khấu nhất còn trống. Còn {free} chỗ.', { free });
  if (z.assignment === 'random') {
    return tx('Khu này không chọn ghế trước: bạn chọn số lượng vé, số ghế được bốc ngẫu nhiên khi thanh toán thành công (ưu tiên các vé trong cùng đơn ngồi cạnh nhau). Còn {free} chỗ.', { free });
  }
  return tx('Khu này xếp ghế theo thứ tự thanh toán: ai thanh toán trước được xếp ghế gần sân khấu và gần giữa hơn (các vé trong cùng đơn ngồi cạnh nhau nếu còn chỗ). Còn {free} chỗ.', { free });
}

export const quantityUnit = (z) => {
  if (z.kind === 'standing') return tx('vé đứng');
  const note = ASSIGNMENT_SHORT[z.assignment];
  return note ? tx('vé · {v0}', { v0: note }) : tx('vé');
};
