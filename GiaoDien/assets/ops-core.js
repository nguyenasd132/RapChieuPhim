/**
 * Pure operational core for XiTrum Staff & Admin workflows (zero DOM, zero clock, zero network).
 * Shared by Staff POS / Shift Handover runtime and Stage 5 property verification (verify/ops-check.mjs).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.XiTrumOpsCore = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const DENOMINATIONS = [500000, 200000, 100000, 50000, 20000, 10000, 5000, 2000, 1000, 500];

  const PAYMENT_METHOD_LABELS = {
    TIEN_MAT: 'Tiền mặt',
    THE_POS: 'Thẻ POS',
    QR_NGAN_HANG: 'QR Ngân hàng',
    MOMO: 'Ví MoMo',
    ZALOPAY: 'Ví ZaloPay',
    VNPAY: 'VNPay',
    VI_XITRUM: 'Ví XiTrum',
  };

  function formatPaymentMethod(code) {
    if (typeof code !== 'string') return 'Khác';
    const key = code.trim().toUpperCase();
    return PAYMENT_METHOD_LABELS[key] || code;
  }

  function formatVnDate(isoDate) {
    if (typeof isoDate !== 'string') return '—';
    const m = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return isoDate;
    return `${m[3]}/${m[2]}/${m[1]}`;
  }

  /**
   * Computes cash drawer totals from denomination counts.
   * Rejects negative or non-finite quantities safely (clamps to integer >= 0).
   */
  function computeCashCount(counts) {
    if (!counts || typeof counts !== 'object' || Array.isArray(counts)) {
      throw new Error('Bảng kê tiền mặt phải là một đối tượng.');
    }
    let total = 0;
    const normalized = {};
    for (const denom of DENOMINATIONS) {
      const raw = counts[denom] ?? counts[String(denom)] ?? 0;
      const qty = Number(raw);
      if (!Number.isFinite(qty) || qty < 0 || !Number.isInteger(qty)) {
        throw new Error(`Số tờ mệnh giá ${denom} phải là số nguyên không âm.`);
      }
      normalized[String(denom)] = qty;
      total += denom * qty;
    }
    return { total, counts: normalized };
  }

  /**
   * Decomposes an expected cash amount (in VND) into standard denominations.
   * Returns { counts, matchedTotal, remainder }.
   */
  function decomposeVndDenominations(amount) {
    const target = Number(amount);
    if (!Number.isFinite(target) || target < 0 || !Number.isInteger(target)) {
      throw new Error('Số tiền cần quy đổi phải là số nguyên không âm.');
    }
    let rem = target;
    const counts = {};
    for (const denom of DENOMINATIONS) {
      const qty = Math.floor(rem / denom);
      counts[String(denom)] = qty;
      rem -= qty * denom;
    }
    return { counts, matchedTotal: target - rem, remainder: rem };
  }

  /**
   * Computes shift reconciliation summary and header badge state.
   * Guarantees invariant: variance === countedCash - systemCash, and
   * status 'MATCHED' is ONLY returned when variance === 0.
   */
  function evaluateShiftReconciliation(systemCash, counts) {
    const sys = Number(systemCash);
    if (!Number.isFinite(sys) || sys < 0) {
      throw new Error('Tiền mặt hệ thống phải là số không âm.');
    }
    const { total: countedCash, counts: normalized } = computeCashCount(counts);
    const variance = countedCash - sys;
    let status = 'MATCHED';
    let badgeText = 'Khớp két hệ thống';
    let tone = 'success';
    let requiresNote = false;

    if (variance === 0) {
      status = 'MATCHED';
      badgeText = 'Khớp két hệ thống';
      tone = 'success';
      requiresNote = false;
    } else if (countedCash === 0 && sys > 0) {
      status = 'UNCOUNTED';
      badgeText = 'Chưa kiểm đếm két';
      tone = 'warning';
      requiresNote = true;
    } else if (variance > 0) {
      status = 'OVER';
      badgeText = 'Dư két — cần ghi chú';
      tone = 'warning';
      requiresNote = true;
    } else {
      status = 'SHORT';
      badgeText = 'Thiếu két — cần ghi chú';
      tone = 'error';
      requiresNote = true;
    }

    return {
      systemCash: sys,
      countedCash,
      variance,
      counts: normalized,
      status,
      badgeText,
      tone,
      requiresNote,
    };
  }

  /**
   * Validates whether closing a shift is allowed given cash variance, non-cash variance, and note.
   */
  function canCloseShift(cashVariance, expectedOther, actualOther, note) {
    const expO = Number(expectedOther ?? 0);
    const actO = Number(actualOther ?? 0);
    if (!Number.isFinite(expO) || !Number.isFinite(actO) || actO < 0) {
      return { ok: false, reason: 'Số tiền phương thức khác không hợp lệ.' };
    }
    const hasDiff = Number(cashVariance) !== 0 || actO !== expO;
    const trimmed = typeof note === 'string' ? note.trim() : '';
    if (hasDiff && !trimmed) {
      return { ok: false, reason: 'Bắt buộc ghi chú khi số tiền kiểm đếm lệch hệ thống.' };
    }
    return { ok: true, reason: '' };
  }

  /**
   * Pure shift lifecycle state machine: NONE -> DANG_MO -> DA_CHOT -> CONFIRMED.
   */
  function transitionShift(state, action) {
    const validStates = ['NONE', 'DANG_MO', 'DA_CHOT', 'CONFIRMED'];
    if (!state || !validStates.includes(state.status)) {
      throw new Error('Trạng thái ca không hợp lệ.');
    }
    const role = action && action.role;
    switch (action && action.type) {
      case 'OPEN': {
        if (!['NHAN_VIEN_BAN_VE', 'QUAN_LY_CA'].includes(role)) {
          throw new Error('Không có quyền mở ca.');
        }
        if (state.status !== 'NONE') {
          throw new Error('Đang có ca hoạt động hoặc đã chốt.');
        }
        const openingCash = Number(action.openingCash ?? 0);
        if (!Number.isInteger(openingCash) || openingCash < 0) {
          throw new Error('Tiền đầu ca không hợp lệ.');
        }
        return { status: 'DANG_MO', openingCash, systemCash: openingCash, countedCash: 0, variance: -openingCash, confirmedBy: null };
      }
      case 'RECORD_CASH_SALE': {
        if (state.status !== 'DANG_MO') throw new Error('Chỉ ghi nhận doanh thu khi ca đang mở.');
        const amount = Number(action.amount);
        if (!Number.isInteger(amount) || amount <= 0) throw new Error('Số tiền bán phải nguyên dương.');
        const nextSys = state.systemCash + amount;
        return { ...state, systemCash: nextSys, variance: state.countedCash - nextSys };
      }
      case 'CLOSE': {
        if (!['NHAN_VIEN_BAN_VE', 'QUAN_LY_CA'].includes(role)) {
          throw new Error('Không có quyền chốt ca.');
        }
        if (state.status !== 'DANG_MO') throw new Error('Không có ca đang mở để chốt.');
        const evalRes = evaluateShiftReconciliation(state.systemCash, action.counts || {});
        const check = canCloseShift(evalRes.variance, 0, 0, action.note || '');
        if (!check.ok) throw new Error(check.reason);
        return {
          ...state,
          status: 'DA_CHOT',
          countedCash: evalRes.countedCash,
          variance: evalRes.variance,
          confirmedBy: null,
        };
      }
      case 'CONFIRM': {
        if (role !== 'QUAN_LY_CA') throw new Error('Chỉ Trưởng ca mới có quyền xác nhận kết ca.');
        if (state.status !== 'DA_CHOT') throw new Error('Ca chưa chốt nên không thể xác nhận.');
        return { ...state, status: 'CONFIRMED', confirmedBy: String(action.actor || 'truong_ca') };
      }
      default:
        throw new Error('Thao tác ca không hợp lệ.');
    }
  }

  /**
   * Computes POS change amount for cash vs non-cash methods.
   */
  function computePosChange(method, payable, cashGiven) {
    const due = Number(payable);
    const given = Number(cashGiven);
    if (!Number.isFinite(due) || due < 0 || !Number.isFinite(given) || given < 0) {
      throw new Error('Số tiền thanh toán không hợp lệ.');
    }
    if (method !== 'TIEN_MAT') {
      return { sufficient: true, change: 0, shortfall: 0 };
    }
    if (given < due) {
      return { sufficient: false, change: 0, shortfall: due - given };
    }
    return { sufficient: true, change: given - due, shortfall: 0 };
  }

  return {
    DENOMINATIONS,
    PAYMENT_METHOD_LABELS,
    formatPaymentMethod,
    formatVnDate,
    computeCashCount,
    decomposeVndDenominations,
    evaluateShiftReconciliation,
    canCloseShift,
    transitionShift,
    computePosChange,
  };
});
