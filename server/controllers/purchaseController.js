const mongoose = require('mongoose');
const { Purchase, Supplier, Product, Counter, StockTransaction } = require('../models');
const { runInTransaction } = require('../utils/transaction');
const { parseDateRange } = require('../utils/dateRange');
const notifications = require('../utils/notifications');

const DEFAULT_LOW_STOCK_THRESHOLD = notifications.DEFAULT_LOW_STOCK_THRESHOLD || 5;

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

const roundMoney = (val) => Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isValidObjectId = (id) => mongoose.Types.ObjectId.isValid(id);

const httpError = (statusCode, errorType, message, extra = {}) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.errorType = errorType;
  Object.assign(err, extra);
  return err;
};

const ensureDbConnected = (res) => {
  if (mongoose.connection.readyState !== 1) {
    res.status(503).json({
      success: false,
      error: 'DatabaseUnavailable',
      message: 'Database is unavailable. Please verify MongoDB Atlas connection.',
    });
    return false;
  }
  return true;
};

/**
 * Weighted Average Cost (WAC) formula rounded consistently to 2 decimal places.
 * If existing quantity is 0 (or less), returns the new purchase unit cost directly.
 */
const calculateWeightedAverageCost = (prevQty, prevCost, receivedQty, purchaseUnitCost) => {
  const safePrevQty = Math.max(0, Number(prevQty || 0));
  const safePrevCost = Math.max(0, Number(prevCost || 0));
  const safeRecQty = Math.max(0, Number(receivedQty || 0));
  const safeRecCost = Math.max(0, Number(purchaseUnitCost || 0));

  if (safePrevQty === 0) {
    return roundMoney(safeRecCost);
  }
  const totalQty = safePrevQty + safeRecQty;
  if (totalQty === 0) {
    return roundMoney(safeRecCost);
  }
  const blended = (safePrevQty * safePrevCost + safeRecQty * safeRecCost) / totalQty;
  return roundMoney(blended);
};

const formatDateKey = (date = new Date()) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
};

const getNextPurchaseNumber = async (date, session) => {
  const dateKey = formatDateKey(date);
  const counterId = `purchase_${dateKey}`;
  const counter = await Counter.findOneAndUpdate(
    { _id: counterId },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after', session }
  );
  const seq = String(counter?.seq || 1).padStart(4, '0');
  return `PO-${dateKey}-${seq}`;
};

const serializeUserRef = (u) => {
  if (!u) return null;
  if (typeof u === 'object' && (u._id || u.username || u.email)) {
    return {
      id: u._id ? String(u._id) : null,
      username: u.username || null,
      email: u.email || null,
    };
  }
  return { id: String(u), username: null, email: null };
};

const serializePurchase = (doc) => {
  if (!doc) return null;
  const obj = typeof doc.toJSON === 'function' ? doc.toJSON() : { ...doc };
  const id = String(obj._id || obj.id);

  const items = Array.isArray(obj.items)
    ? obj.items.map((item) => ({
        productId: String(item.productId),
        name: item.name,
        sku: item.sku || null,
        category: item.category || '',
        quantity: item.quantity,
        unitCost: roundMoney(item.unitCost),
        lineTotal: roundMoney(item.lineTotal),
        previousQuantity: item.previousQuantity ?? null,
        newQuantity: item.newQuantity ?? null,
        previousCostPrice: item.previousCostPrice !== null && item.previousCostPrice !== undefined ? roundMoney(item.previousCostPrice) : null,
        newCostPrice: item.newCostPrice !== null && item.newCostPrice !== undefined ? roundMoney(item.newCostPrice) : null,
      }))
    : [];

  return {
    id,
    _id: id,
    purchaseNumber: obj.purchaseNumber,
    supplierId: String(obj.supplierId),
    supplierSnapshot: {
      name: obj.supplierSnapshot?.name || 'Unknown supplier',
      contactPerson: obj.supplierSnapshot?.contactPerson || '',
      phone: obj.supplierSnapshot?.phone || '',
      email: obj.supplierSnapshot?.email || '',
    },
    referenceNumber: obj.referenceNumber || '',
    purchaseDate: obj.purchaseDate || obj.createdAt,
    status: obj.status || 'DRAFT',
    items,
    lineItemCount: items.length,
    totalUnits: obj.totalUnits ?? items.reduce((s, i) => s + Number(i.quantity || 0), 0),
    totalAmount: roundMoney(obj.totalAmount),
    notes: obj.notes || '',
    receivedAt: obj.receivedAt || null,
    receivedBy: serializeUserRef(obj.receivedBy),
    createdBy: serializeUserRef(obj.createdBy),
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
};

/**
 * Validate & normalize draft purchase items (merges duplicate productId rows safely).
 * Rejects negative/non-integer quantities and negative unit costs.
 */
const parseAndValidateItems = (rawItems) => {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { error: 'At least one product item is required.' };
  }

  const merged = new Map();
  for (const raw of rawItems) {
    const pid = String(raw?.productId || '').trim();
    if (!isValidObjectId(pid)) {
      return { error: 'One or more purchase items have an invalid product ID.', errorType: 'InvalidProductId' };
    }
    const qty = Number(raw?.quantity);
    if (!Number.isFinite(qty) || !Number.isInteger(qty) || qty < 1) {
      return { error: 'Each purchase item quantity must be a positive whole number.' };
    }
    const cost = Number(raw?.unitCost);
    if (!Number.isFinite(cost) || cost < 0) {
      return { error: 'Each purchase item unit cost must be a non-negative number.' };
    }
    const unitCost = roundMoney(cost);

    if (merged.has(pid)) {
      const existing = merged.get(pid);
      const totalQty = existing.quantity + qty;
      const totalLine = existing.quantity * existing.unitCost + qty * unitCost;
      merged.set(pid, {
        productId: pid,
        quantity: totalQty,
        unitCost: roundMoney(totalLine / totalQty),
      });
    } else {
      merged.set(pid, { productId: pid, quantity: qty, unitCost });
    }
  }

  return { items: Array.from(merged.values()) };
};

/**
 * Parse purchaseDate safely (defaults to now if omitted).
 */
const parsePurchaseDate = (raw) => {
  if (!raw) return { date: new Date() };
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    return { error: 'Invalid purchase date.' };
  }
  return { date: d };
};

/**
 * Compute live purchase expenditure summary (separate from sales revenue & inventory valuation).
 */
const computePurchaseSummary = async () => {
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);

  const [monthAgg, draftCount, recentDocs] = await Promise.all([
    Purchase.aggregate([
      {
        $match: {
          status: 'RECEIVED',
          receivedAt: { $gte: startOfMonth, $lte: endOfMonth },
        },
      },
      {
        $group: {
          _id: null,
          monthPurchaseSpend: { $sum: { $ifNull: ['$totalAmount', 0] } },
          monthReceivedCount: { $sum: 1 },
          monthUnitsReceived: { $sum: { $ifNull: ['$totalUnits', 0] } },
        },
      },
    ]),
    Purchase.countDocuments({ status: 'DRAFT' }),
    Purchase.find()
      .sort({ purchaseDate: -1, createdAt: -1 })
      .limit(5)
      .populate('createdBy', 'username email')
      .populate('receivedBy', 'username email'),
  ]);

  const row = monthAgg[0] || {};
  return {
    monthPurchaseSpend: roundMoney(row.monthPurchaseSpend || 0),
    monthReceivedCount: row.monthReceivedCount || 0,
    monthUnitsReceived: row.monthUnitsReceived || 0,
    pendingDraftCount: draftCount || 0,
    recentPurchases: Array.isArray(recentDocs) ? recentDocs.map(serializePurchase) : [],
  };
};

/**
 * POST /api/purchases
 * Create a DRAFT purchase order (no inventory or ledger modifications occur until received).
 */
const createPurchase = async (req, res, next) => {
  try {
    const { supplierId, referenceNumber = '', purchaseDate: rawDate, items: rawItems, notes = '' } = req.body || {};

    if (!supplierId || !isValidObjectId(supplierId)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidSupplierId',
        message: 'A valid supplier must be selected.',
      });
    }

    const parsedItems = parseAndValidateItems(rawItems);
    if (parsedItems.error) {
      return res.status(400).json({
        success: false,
        error: parsedItems.errorType || 'ValidationError',
        message: parsedItems.error,
      });
    }

    const parsedDate = parsePurchaseDate(rawDate);
    if (parsedDate.error) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: parsedDate.error,
      });
    }

    const cleanRef = typeof referenceNumber === 'string' ? referenceNumber.trim() : '';
    const cleanNotes = typeof notes === 'string' ? notes.trim() : '';
    if (cleanRef.length > 80) {
      return res.status(400).json({ success: false, error: 'ValidationError', message: 'Reference number cannot exceed 80 characters.' });
    }
    if (cleanNotes.length > 1000) {
      return res.status(400).json({ success: false, error: 'ValidationError', message: 'Notes cannot exceed 1000 characters.' });
    }

    if (!ensureDbConnected(res)) return;

    const performedBy = req.user?._id || req.user?.id || null;

    const created = await runInTransaction(async (session) => {
      const supplier = await Supplier.findById(supplierId).session(session);
      if (!supplier) {
        throw httpError(404, 'SupplierNotFound', 'Selected supplier was not found.');
      }
      if (supplier.isArchived) {
        throw httpError(400, 'SupplierArchived', `Supplier "${supplier.name}" is archived and cannot be used for new purchases.`);
      }

      const itemSnapshots = [];
      let totalUnits = 0;
      let totalAmount = 0;

      for (const reqItem of parsedItems.items) {
        const product = await Product.findById(reqItem.productId).session(session);
        if (!product) {
          throw httpError(404, 'ProductNotFound', 'One of the selected products no longer exists.');
        }
        if (product.isArchived) {
          throw httpError(400, 'ProductArchived', `"${product.name}" is archived and cannot be purchased.`);
        }

        const lineTotal = roundMoney(reqItem.quantity * reqItem.unitCost);
        totalUnits += reqItem.quantity;
        totalAmount = roundMoney(totalAmount + lineTotal);

        itemSnapshots.push({
          productId: product._id,
          name: product.name,
          sku: product.sku || null,
          category: product.category || '',
          quantity: reqItem.quantity,
          unitCost: reqItem.unitCost,
          lineTotal,
        });
      }

      const purchaseNumber = await getNextPurchaseNumber(parsedDate.date, session);

      const [purchaseDoc] = await Purchase.create(
        [
          {
            purchaseNumber,
            supplierId: supplier._id,
            supplierSnapshot: {
              name: supplier.name,
              contactPerson: supplier.contactPerson || '',
              phone: supplier.phone || '',
              email: supplier.email || '',
            },
            referenceNumber: cleanRef,
            purchaseDate: parsedDate.date,
            status: 'DRAFT',
            items: itemSnapshots,
            totalUnits,
            totalAmount,
            notes: cleanNotes,
            createdBy: performedBy,
          },
        ],
        { session }
      );

      return purchaseDoc;
    });

    return res.status(201).json({
      success: true,
      message: `Draft purchase ${created.purchaseNumber} created. Receive it to add stock.`,
      data: serializePurchase(created),
    });
  } catch (error) {
    if (error && error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.errorType || 'PurchaseError',
        message: error.message,
      });
    }
    return next(error);
  }
};

/**
 * PUT /api/purchases/:id
 * Edit a DRAFT purchase only. RECEIVED purchases are immutable (405).
 */
const updatePurchase = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, error: 'InvalidPurchaseId', message: 'Invalid purchase ID format.' });
    }
    if (!ensureDbConnected(res)) return;

    const existing = await Purchase.findById(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'PurchaseNotFound', message: 'Purchase not found.' });
    }
    if (existing.status === 'RECEIVED') {
      return res.status(405).json({
        success: false,
        error: 'PurchaseImmutable',
        message: 'Received purchases are immutable and cannot be edited.',
      });
    }

    const { supplierId, referenceNumber, purchaseDate: rawDate, items: rawItems, notes } = req.body || {};
    const updates = {};

    if (supplierId !== undefined) {
      if (!isValidObjectId(supplierId)) {
        return res.status(400).json({ success: false, error: 'InvalidSupplierId', message: 'Invalid supplier ID.' });
      }
      const supplier = await Supplier.findById(supplierId);
      if (!supplier) {
        return res.status(404).json({ success: false, error: 'SupplierNotFound', message: 'Selected supplier was not found.' });
      }
      if (supplier.isArchived) {
        return res.status(400).json({ success: false, error: 'SupplierArchived', message: `Supplier "${supplier.name}" is archived.` });
      }
      updates.supplierId = supplier._id;
      updates.supplierSnapshot = {
        name: supplier.name,
        contactPerson: supplier.contactPerson || '',
        phone: supplier.phone || '',
        email: supplier.email || '',
      };
    }

    if (referenceNumber !== undefined) {
      const cleanRef = typeof referenceNumber === 'string' ? referenceNumber.trim() : '';
      if (cleanRef.length > 80) {
        return res.status(400).json({ success: false, error: 'ValidationError', message: 'Reference number cannot exceed 80 characters.' });
      }
      updates.referenceNumber = cleanRef;
    }

    if (rawDate !== undefined) {
      const parsedDate = parsePurchaseDate(rawDate);
      if (parsedDate.error) {
        return res.status(400).json({ success: false, error: 'ValidationError', message: parsedDate.error });
      }
      updates.purchaseDate = parsedDate.date;
    }

    if (notes !== undefined) {
      const cleanNotes = typeof notes === 'string' ? notes.trim() : '';
      if (cleanNotes.length > 1000) {
        return res.status(400).json({ success: false, error: 'ValidationError', message: 'Notes cannot exceed 1000 characters.' });
      }
      updates.notes = cleanNotes;
    }

    if (rawItems !== undefined) {
      const parsedItems = parseAndValidateItems(rawItems);
      if (parsedItems.error) {
        return res.status(400).json({
          success: false,
          error: parsedItems.errorType || 'ValidationError',
          message: parsedItems.error,
        });
      }

      const itemSnapshots = [];
      let totalUnits = 0;
      let totalAmount = 0;
      for (const reqItem of parsedItems.items) {
        const product = await Product.findById(reqItem.productId);
        if (!product) {
          return res.status(404).json({ success: false, error: 'ProductNotFound', message: 'One of the selected products no longer exists.' });
        }
        if (product.isArchived) {
          return res.status(400).json({ success: false, error: 'ProductArchived', message: `"${product.name}" is archived.` });
        }
        const lineTotal = roundMoney(reqItem.quantity * reqItem.unitCost);
        totalUnits += reqItem.quantity;
        totalAmount = roundMoney(totalAmount + lineTotal);
        itemSnapshots.push({
          productId: product._id,
          name: product.name,
          sku: product.sku || null,
          category: product.category || '',
          quantity: reqItem.quantity,
          unitCost: reqItem.unitCost,
          lineTotal,
        });
      }
      updates.items = itemSnapshots;
      updates.totalUnits = totalUnits;
      updates.totalAmount = totalAmount;
    }

    const updated = await Purchase.findOneAndUpdate(
      { _id: id, status: 'DRAFT' },
      { $set: updates },
      { returnDocument: 'after', runValidators: true }
    );

    if (!updated) {
      return res.status(409).json({
        success: false,
        error: 'PurchaseImmutable',
        message: 'Purchase status changed while editing; received purchases cannot be modified.',
      });
    }

    return res.status(200).json({
      success: true,
      message: `Draft purchase ${updated.purchaseNumber} updated.`,
      data: serializePurchase(updated),
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * DELETE /api/purchases/:id
 * Delete a DRAFT purchase only. RECEIVED purchases are immutable (405).
 */
const deletePurchase = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, error: 'InvalidPurchaseId', message: 'Invalid purchase ID format.' });
    }
    if (!ensureDbConnected(res)) return;

    const existing = await Purchase.findById(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'PurchaseNotFound', message: 'Purchase not found.' });
    }
    if (existing.status === 'RECEIVED') {
      return res.status(405).json({
        success: false,
        error: 'PurchaseImmutable',
        message: 'Received purchases are immutable and cannot be deleted.',
      });
    }

    const deleted = await Purchase.findOneAndDelete({ _id: id, status: 'DRAFT' });
    if (!deleted) {
      return res.status(409).json({
        success: false,
        error: 'PurchaseImmutable',
        message: 'Purchase was already received and cannot be deleted.',
      });
    }

    return res.status(200).json({
      success: true,
      message: `Draft purchase ${deleted.purchaseNumber} deleted.`,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * POST /api/purchases/:id/receive
 * Atomically transitions DRAFT -> RECEIVED inside a MongoDB transaction:
 * - Prevents duplicate receiving via conditional status guard + optional receiveRequestId
 * - Increases Product.quantity and updates Product.costPrice via Weighted Average Cost (WAC)
 * - Records prev/new quantity and prev/new costPrice on each Purchase line snapshot
 * - Appends immutable PURCHASE StockTransaction ledger entry for every line item
 */
const receivePurchase = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, error: 'InvalidPurchaseId', message: 'Invalid purchase ID format.' });
    }
    if (!ensureDbConnected(res)) return;

    const rawReqId = req.body?.receiveRequestId;
    const receiveRequestId =
      typeof rawReqId === 'string' && rawReqId.trim()
        ? rawReqId.trim().slice(0, 120)
        : undefined;

    const receivedBy = req.user?._id || req.user?.id || null;
    const receivedAt = new Date();

    const { receivedPurchase, restockEvents } = await runInTransaction(async (session) => {
      // Idempotency guard for retried receive requests
      if (receiveRequestId) {
        const dup = await Purchase.findOne({ receiveRequestId }).session(session);
        if (dup) {
          throw httpError(
            409,
            'AlreadyReceived',
            `Purchase ${dup.purchaseNumber} has already been received.`
          );
        }
      }

      // Atomically claim the DRAFT purchase so concurrent receive calls cannot double-add stock
      const claimed = await Purchase.findOneAndUpdate(
        { _id: id, status: 'DRAFT' },
        {
          $set: {
            status: 'RECEIVED',
            receivedAt,
            receivedBy,
            ...(receiveRequestId ? { receiveRequestId } : {}),
          },
        },
        { session, returnDocument: 'after' }
      );

      if (!claimed) {
        const current = await Purchase.findById(id).session(session);
        if (!current) {
          throw httpError(404, 'PurchaseNotFound', 'Purchase not found.');
        }
        throw httpError(
          409,
          'AlreadyReceived',
          `Purchase ${current.purchaseNumber} has already been received.`
        );
      }

      const updatedItems = [];
      const txPayloads = [];
      const pendingRestockEvents = [];

      for (const item of claimed.items) {
        const product = await Product.findById(item.productId).session(session);
        if (!product) {
          throw httpError(
            404,
            'ProductNotFound',
            `Product "${item.name}" no longer exists. Purchase receipt rolled back.`
          );
        }
        if (product.isArchived) {
          throw httpError(
            400,
            'ProductArchived',
            `Product "${product.name}" is archived and cannot receive stock. Restore it first or edit this draft.`
          );
        }

        const prevQty = Number(product.quantity || 0);
        const prevCost = roundMoney(product.costPrice || 0);
        const recQty = Number(item.quantity);
        const recUnitCost = roundMoney(item.unitCost);

        const newQty = prevQty + recQty;
        const newCostPrice = calculateWeightedAverageCost(prevQty, prevCost, recQty, recUnitCost);

        const updatedProduct = await Product.findByIdAndUpdate(
          product._id,
          {
            $set: {
              quantity: newQty,
              costPrice: newCostPrice,
              notificationReconciliationPending: true,
            },
            $inc: { alertRevision: 1 },
          },
          { session, returnDocument: 'after' }
        );

        pendingRestockEvents.push({
          committed: true,
          source: 'PURCHASE',
          sourceId: String(claimed._id),
          referenceId: claimed.purchaseNumber,
          productId: String(product._id),
          productName: product.name,
          sku: product.sku || '',
          category: product.category || '',
          previousQuantity: prevQty,
          newQuantity: newQty,
          thresholdUsed: product.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD,
          alertRevision: Number(updatedProduct?.alertRevision ?? (Number(product.alertRevision ?? 0) + 1)),
        });

        updatedItems.push({
          productId: item.productId,
          name: item.name,
          sku: item.sku || null,
          category: item.category || '',
          quantity: recQty,
          unitCost: recUnitCost,
          lineTotal: roundMoney(recQty * recUnitCost),
          previousQuantity: prevQty,
          newQuantity: newQty,
          previousCostPrice: prevCost,
          newCostPrice,
        });

        txPayloads.push({
          productId: product._id,
          transactionType: 'PURCHASE',
          previousQuantity: prevQty,
          changeAmount: recQty,
          newQuantity: newQty,
          reason: `Purchase (${claimed.purchaseNumber})`,
          note: `Received from ${claimed.supplierSnapshot?.name || 'Supplier'} @ ${recUnitCost.toFixed(2)}/unit (WAC: ${prevCost.toFixed(2)} → ${newCostPrice.toFixed(2)})`,
          referenceType: 'PURCHASE',
          purchaseId: claimed._id,
          purchaseNumber: claimed.purchaseNumber,
          performedBy: receivedBy,
        });
      }

      const finalDoc = await Purchase.findByIdAndUpdate(
        claimed._id,
        { $set: { items: updatedItems } },
        { session, returnDocument: 'after' }
      );

      await StockTransaction.insertMany(txPayloads, { session });

      return { receivedPurchase: finalDoc, restockEvents: pendingRestockEvents };
    });

    // Post-commit alert reconciliation & RESTOCKED notices (never fails committed receipt)
    try {
      const affectedProductIds = Array.from(
        new Set(restockEvents.map((ev) => String(ev.productId)))
      );
      if (affectedProductIds.length > 0) {
        await notifications.safeReconcileProductAlerts(affectedProductIds, {
          source: 'PURCHASE',
          referenceId: receivedPurchase.purchaseNumber,
          allowNewAlerts: true,
        });
        await notifications.emitRestockedNotifications(restockEvents);
      }
    } catch (notifErr) {
      console.error('[Purchase Post-Commit Notification Error]', notifErr?.message || 'Unknown error');
    }

    const populated = await Purchase.findById(receivedPurchase._id)
      .populate('createdBy', 'username email')
      .populate('receivedBy', 'username email');

    return res.status(200).json({
      success: true,
      message: `Purchase ${receivedPurchase.purchaseNumber} received. Stock and weighted-average cost updated.`,
      data: serializePurchase(populated || receivedPurchase),
    });
  } catch (error) {
    if (error && error.code === 11000) {
      return res.status(409).json({
        success: false,
        error: 'AlreadyReceived',
        message: 'This purchase has already been received.',
      });
    }
    if (error && error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.errorType || 'ReceiveError',
        message: error.message,
      });
    }
    return next(error);
  }
};

/**
 * GET /api/purchases
 */
const getPurchases = async (req, res, next) => {
  try {
    if (!ensureDbConnected(res)) return;

    const {
      search = '',
      supplierId = '',
      status = '',
      sort = 'purchaseDate_desc',
      page: rawPage = DEFAULT_PAGE,
      limit: rawLimit = DEFAULT_LIMIT,
    } = req.query;

    const filter = {};

    const trimmedStatus = String(status).trim().toUpperCase();
    if (trimmedStatus && trimmedStatus !== 'ALL') {
      if (!Purchase.STATUSES.includes(trimmedStatus)) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: `Status filter must be one of: ${Purchase.STATUSES.join(', ')}.`,
        });
      }
      filter.status = trimmedStatus;
    }

    if (supplierId && String(supplierId).toLowerCase() !== 'all') {
      if (!isValidObjectId(supplierId)) {
        return res.status(400).json({
          success: false,
          error: 'InvalidSupplierId',
          message: 'Invalid supplierId filter.',
        });
      }
      filter.supplierId = new mongoose.Types.ObjectId(supplierId);
    }

    if (req.query.startDate || req.query.endDate) {
      const range = parseDateRange(req.query);
      if (range.error) {
        return res.status(400).json({
          success: false,
          error: range.errorType,
          message: range.error,
        });
      }
      if (range.dateFilter) filter.purchaseDate = range.dateFilter;
    }

    const trimmedSearch = String(search).trim();
    if (trimmedSearch) {
      const rx = new RegExp(escapeRegex(trimmedSearch), 'i');
      filter.$or = [
        { purchaseNumber: rx },
        { referenceNumber: rx },
        { 'supplierSnapshot.name': rx },
      ];
    }

    const sortMap = {
      purchaseDate_desc: { purchaseDate: -1, createdAt: -1 },
      purchaseDate_asc: { purchaseDate: 1, createdAt: 1 },
      amount_desc: { totalAmount: -1, purchaseDate: -1 },
      amount_asc: { totalAmount: 1, purchaseDate: -1 },
    };
    const sortObj = sortMap[sort] || sortMap.purchaseDate_desc;
    const page = Math.max(1, parseInt(rawPage, 10) || DEFAULT_PAGE);
    const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(rawLimit, 10) || DEFAULT_LIMIT));
    const skip = (page - 1) * limit;

    const [total, docs] = await Promise.all([
      Purchase.countDocuments(filter),
      Purchase.find(filter)
        .sort(sortObj)
        .skip(skip)
        .limit(limit)
        .populate('createdBy', 'username email')
        .populate('receivedBy', 'username email'),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.status(200).json({
      success: true,
      data: docs.map(serializePurchase),
      pagination: {
        total,
        page,
        limit,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/purchases/summary
 */
const getPurchaseSummary = async (req, res, next) => {
  try {
    if (!ensureDbConnected(res)) return;
    const summary = await computePurchaseSummary();
    return res.status(200).json({
      success: true,
      data: summary,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/purchases/:id
 */
const getPurchaseById = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, error: 'InvalidPurchaseId', message: 'Invalid purchase ID format.' });
    }
    if (!ensureDbConnected(res)) return;

    const doc = await Purchase.findById(id)
      .populate('createdBy', 'username email')
      .populate('receivedBy', 'username email');
    if (!doc) {
      return res.status(404).json({ success: false, error: 'PurchaseNotFound', message: 'Purchase not found.' });
    }

    return res.status(200).json({
      success: true,
      data: serializePurchase(doc),
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  createPurchase,
  updatePurchase,
  deletePurchase,
  receivePurchase,
  getPurchases,
  getPurchaseSummary,
  getPurchaseById,
  computePurchaseSummary,
  calculateWeightedAverageCost,
  serializePurchase,
};
