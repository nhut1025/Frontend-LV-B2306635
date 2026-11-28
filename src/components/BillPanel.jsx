// src/components/BillPanel.jsx
//
// Panel hiển thị bill của 1 bàn đang co_khach: danh sách món đã gọi + form
// thêm món mới. Dùng chung cho phuc_vu (Phase 5: gọi món) và sau này thu_ngan
// (Phase 7: xem bill để thanh toán) — tách riêng component để tái dùng, tránh
// phải viết lại logic gọi API ở 2 trang khác nhau.

import { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Minus, Plus, Search, Trash2, Users, X } from 'lucide-react';
import Alert from './Alert';
import { billsApi } from '../api/bills';
import { dishesApi } from '../api/dishes';
import { getErrorMessage } from '../api/client';

const ITEM_STATUS_LABEL = {
  cho_xac_nhan: 'Chờ xác nhận',
  dang_che_bien: 'Đang chế biến',
  san_sang: 'Sẵn sàng',
  da_phuc_vu: 'Đã phục vụ',
};

function normalizeSearchText(value) {
  return String(value || '')
    .toLocaleLowerCase('vi')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

// canEdit: true nếu người xem được phép thêm/xoá món (phuc_vu). thu_ngan sau
// này truyền canEdit=false để chỉ xem, không sửa.
export default function BillPanel({ tableId, canEdit = true }) {
  const [bill, setBill] = useState(null);
  const [items, setItems] = useState([]);
  const [dishes, setDishes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dishError, setDishError] = useState('');

  const [dishId, setDishId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState('');
  const [dishSearch, setDishSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const [removingId, setRemovingId] = useState(null);

  async function loadBill() {
    setLoading(true);
    setError('');
    try {
      const res = await billsApi.getByTable(tableId);
      setBill(res.data.bill);
      setItems(res.data.items || []);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  async function loadDishes() {
    try {
      const res = await dishesApi.list({ available_only: 'true' });
      setDishes(res.data.dishes || []);
      setDishError('');
    } catch (err) {
      setDishError(getErrorMessage(err));
    }
  }

  useEffect(() => {
    loadBill();
    if (canEdit) loadDishes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tableId]);

  async function handleAddItem(e) {
    e.preventDefault();
    if (!dishId || !quantity || quantity <= 0) return;
    setAdding(true);
    setError('');
    try {
      const res = await billsApi.addItem(bill.id, { dish_id: Number(dishId), quantity: Number(quantity), note: note || undefined });
      setItems(res.data.items || []);
      setDishId('');
      setQuantity(1);
      setNote('');
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setAdding(false);
    }
  }

  async function handleRemoveItem(itemId) {
    setRemovingId(itemId);
    setError('');
    try {
      const res = await billsApi.removeItem(bill.id, itemId);
      setItems(res.data.items || []);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setRemovingId(null);
    }
  }

  const total = items.reduce((sum, item) => sum + Number(item.unit_price) * item.quantity, 0);
  const paymentRequested = Boolean(bill?.payment_method);
  const selectedDish = dishes.find((dish) => String(dish.id) === String(dishId));
  const filteredDishes = useMemo(() => {
    const query = normalizeSearchText(dishSearch);
    if (!query) return dishes;
    return dishes.filter((dish) => (
      normalizeSearchText(`${dish.name} ${dish.category || ''}`).includes(query)
    ));
  }, [dishSearch, dishes]);

  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <Loader2 className="animate-spin text-slate-400" size={22} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error && <Alert type="error">{error}</Alert>}
      {paymentRequested && (
        <Alert type="info">Bill đã gửi yêu cầu thanh toán, tạm thời không thể thay đổi món.</Alert>
      )}

      {items.length === 0 ? (
        <p className="text-center text-sm text-slate-500">Chưa gọi món nào.</p>
      ) : (
        <div className="space-y-2">
          {items.map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-ink">
                  {item.quantity}× {item.dish_name}
                </p>
                <p className="text-xs text-slate-500">
                  {Number(item.unit_price).toLocaleString('vi-VN')}đ · {ITEM_STATUS_LABEL[item.status] || item.status}
                  {item.note && ` · ${item.note}`}
                </p>
                {item.accepted_by_name && (
                  <p className="mt-0.5 text-xs text-slate-500">
                    Người nhận món: {item.accepted_by_name}
                  </p>
                )}
              </div>
              {canEdit && !paymentRequested && item.status === 'cho_xac_nhan' && (
                <button
                  type="button"
                  onClick={() => handleRemoveItem(item.id)}
                  disabled={removingId === item.id}
                  className="rounded-full p-1.5 text-slate-400 hover:bg-white hover:text-clay-500"
                  aria-label="Xoá món"
                >
                  {removingId === item.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between border-t border-slate-200 pt-3 text-sm font-medium text-ink">
        <span>Tạm tính</span>
        <span>{total.toLocaleString('vi-VN')}đ</span>
      </div>

      {canEdit && !paymentRequested && (
        <form onSubmit={handleAddItem} className="space-y-4 border-t border-slate-200 pt-4">
          <div>
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-semibold text-ink">Thêm món vào bill</h3>
                <p className="mt-0.5 text-xs text-slate-500">Tìm và chọn món khả dụng</p>
              </div>
              <span className="rounded-full bg-basil-50 px-2.5 py-1 text-xs font-medium text-basil-700">
                {filteredDishes.length} món
              </span>
            </div>

            {dishError ? (
              <Alert type="error">{dishError}</Alert>
            ) : (
              <>
                <label className="relative block">
                  <Search size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={dishSearch}
                    onChange={(e) => setDishSearch(e.target.value)}
                    className="field-input w-full py-3 pl-10 pr-10"
                    placeholder="Tìm theo tên món hoặc danh mục..."
                    aria-label="Tìm món trong thực đơn"
                    autoComplete="off"
                  />
                  {dishSearch && (
                    <button
                      type="button"
                      onClick={() => setDishSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-ink"
                      aria-label="Xóa nội dung tìm kiếm"
                    >
                      <X size={15} />
                    </button>
                  )}
                </label>

                <div className="mt-3 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/70 p-2">
                  {filteredDishes.length === 0 ? (
                    <p className="px-3 py-8 text-center text-sm text-slate-500">
                      {dishes.length === 0 ? 'Không có món khả dụng.' : 'Không tìm thấy món phù hợp.'}
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {filteredDishes.map((dish) => {
                        const selected = String(dish.id) === String(dishId);
                        return (
                          <button
                            key={dish.id}
                            type="button"
                            onClick={() => setDishId(String(dish.id))}
                            aria-pressed={selected}
                            className={`flex min-h-[76px] items-center justify-between gap-3 rounded-xl border bg-white px-3 py-2.5 text-left transition hover:border-basil-300 hover:shadow-sm ${
                              selected ? 'border-basil-500 bg-basil-50 ring-2 ring-basil-100' : 'border-slate-200'
                            }`}
                          >
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-semibold text-ink">{dish.name}</span>
                              <span className="mt-1 block truncate text-xs text-slate-500">
                                {dish.category || 'Món ăn'}
                              </span>
                            </span>
                            <span className="shrink-0 text-right">
                              <span className="block text-sm font-semibold text-basil-700">
                                {Number(dish.price).toLocaleString('vi-VN')}đ
                              </span>
                              {selected && <Check size={16} className="ml-auto mt-1 text-basil-600" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <div className="min-w-0 rounded-xl bg-basil-50 px-3 py-2.5">
              <p className="text-xs font-medium uppercase tracking-wide text-basil-700">Món đang chọn</p>
              <p className="mt-1 truncate text-sm font-semibold text-ink">
                {selectedDish ? selectedDish.name : 'Chưa chọn món'}
              </p>
              {selectedDish && (
                <p className="mt-0.5 text-sm text-slate-600">
                  {Number(selectedDish.price).toLocaleString('vi-VN')}đ / món
                </p>
              )}
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600" htmlFor="bill-item-quantity">
                Số lượng
              </label>
              <div className="flex h-11 items-center rounded-xl border border-slate-200 bg-white">
                <button
                  type="button"
                  onClick={() => setQuantity((current) => Math.max(1, Number(current) - 1))}
                  disabled={Number(quantity) <= 1}
                  className="h-full rounded-l-xl px-3 text-slate-500 hover:bg-slate-50 disabled:opacity-40"
                  aria-label="Giảm số lượng"
                >
                  <Minus size={15} />
                </button>
                <input
                  id="bill-item-quantity"
                  type="number"
                  min="1"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="h-full w-12 border-0 bg-transparent p-0 text-center text-sm font-semibold focus:ring-0"
                  required
                />
                <button
                  type="button"
                  onClick={() => setQuantity((current) => Number(current) + 1)}
                  className="h-full rounded-r-xl px-3 text-slate-500 hover:bg-slate-50"
                  aria-label="Tăng số lượng"
                >
                  <Plus size={15} />
                </button>
              </div>
            </div>
          </div>

          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="field-input w-full"
            placeholder="Ghi chú cho bếp (ít cay, không hành...)"
          />
          <button type="submit" disabled={adding || !dishId || Boolean(dishError)} className="btn-primary w-full justify-center py-3">
            {adding ? <Loader2 size={17} className="animate-spin" /> : <Plus size={17} />}
            {adding ? 'Đang thêm món...' : 'Thêm món vào bill'}
          </button>
        </form>
      )}
    </div>
  );
}