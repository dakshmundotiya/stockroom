const mongoose = require('mongoose');
const { Product, Sale, Customer, Counter, StockTransaction, Settings } = require('../models');
const { runInTransaction } = require('../utils/transaction');
const { calculateSaleTaxes } = require('../utils/tax');
const { isValidStateCode } = require('../utils/indianStates');
const notifications = require('../utils/notifications');

const PAYMENT_METHODS = Sale.PAYMENT_METHODS || ['CASH', 'UPI', 'CARD', 'OTHER'];
const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

const roundMoney = (val) => Math.round((Number(val) + Number.EPSILON) * 100) / 100;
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

const formatDateKey = (date = new Date()) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
};

const getNextInvoiceNumber = async (saleDate, session) => {
  const dateKey = formatDateKey(saleDate);
  const counterId = `invoice_${dateKey}`;
  const counter = await Counter.findOneAndUpdate(
    { _id: counterId },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after', session }
  );
  const seq = String(counter?.seq || 1).padStart(4, '0');
  return `INV-${dateKey}-${seq}`;
};

const serializeSale = (doc) => {
  if (!doc) return null;
  const obj = typeof doc.toJSON === 'function' ? doc.toJSON() : { ...doc };
  const id = String(obj._id || obj.id);

  let createdBy = null;
  if (obj.createdBy && typeof obj.createdBy === 'object' && (obj.createdBy._id || obj.createdBy.username || obj.createdBy.email)) {
    createdBy = {
      id: obj.createdBy._id ? String(obj.createdBy._id) : null,
      username: obj.createdBy.username || null,
      email: obj.createdBy.email || null,
    };
  } else if (obj.createdBy) {
    createdBy = { id: String(obj.createdBy), username: null, email: null };
  }

  const items = Array.isArray(obj.items)
    ? obj.items.map((item) => ({
        productId: String(item.productId),
        name: item.name,
        sku: item.sku || null,
        category: item.category || '',
        quantity: item.quantity,
        unitPrice: roundMoney(item.unitPrice),
        unitCost: roundMoney(item.unitCost),
        lineTotal: roundMoney(item.lineTotal),
        lineCost: roundMoney(item.lineCost),
        hsnSacCode: item.hsnSacCode || '',
        taxClassification: item.taxClassification || null,
        gstApplicable: item.gstApplicable !== undefined ? Boolean(item.gstApplicable) : undefined,
        gstRate: item.gstRate !== undefined ? item.gstRate : undefined,
        taxPricingMode: item.taxPricingMode !== undefined ? item.taxPricingMode : undefined,
        discountAllocated: item.discountAllocated !== undefined ? roundMoney(item.discountAllocated) : undefined,
        taxableValue: item.taxableValue !== undefined ? roundMoney(item.taxableValue) : undefined,
        cgstRate: item.cgstRate !== undefined ? roundMoney(item.cgstRate) : undefined,
        cgstAmount: item.cgstAmount !== undefined ? roundMoney(item.cgstAmount) : undefined,
        sgstRate: item.sgstRate !== undefined ? roundMoney(item.sgstRate) : undefined,
        sgstAmount: item.sgstAmount !== undefined ? roundMoney(item.sgstAmount) : undefined,
        igstRate: item.igstRate !== undefined ? roundMoney(item.igstRate) : undefined,
        igstAmount: item.igstAmount !== undefined ? roundMoney(item.igstAmount) : undefined,
        totalTax: item.totalTax !== undefined ? roundMoney(item.totalTax) : undefined,
        linePayable: item.linePayable !== undefined ? roundMoney(item.linePayable) : undefined,
      }))
    : [];

  const itemCount = items.reduce((sum, item) => sum + (item.quantity || 0), 0);

  const snapshotName = obj.customerSnapshot?.name || obj.customerName || '';
  const snapshotPhone = obj.customerSnapshot?.phone || obj.customerPhone || '';
  const snapshotEmail = obj.customerSnapshot?.email || '';
  const snapshotAddress = obj.customerSnapshot?.address || '';
  const snapshotGstin = obj.customerSnapshot?.gstin || '';
  const snapshotStateCode = obj.customerSnapshot?.stateCode || '';

  return {
    id,
    _id: id,
    invoiceNumber: obj.invoiceNumber,
    items,
    itemCount,
    lineItemCount: items.length,
    subtotal: roundMoney(obj.subtotal),
    discount: roundMoney(obj.discount || 0),
    total: roundMoney(obj.total),
    taxSnapshot: obj.taxSnapshot
      ? {
          gstApplied: Boolean(obj.taxSnapshot.gstApplied),
          registrationType: obj.taxSnapshot.registrationType || 'NONE',
          businessLegalName: obj.taxSnapshot.businessLegalName || '',
          businessGstin: obj.taxSnapshot.businessGstin || '',
          businessStateCode: obj.taxSnapshot.businessStateCode || '',
          businessStateName: obj.taxSnapshot.businessStateName || '',
          placeOfSupplyStateCode: obj.taxSnapshot.placeOfSupplyStateCode || '',
          placeOfSupplyStateName: obj.taxSnapshot.placeOfSupplyStateName || '',
          supplyType: obj.taxSnapshot.supplyType || 'NOT_APPLICABLE',
          customerGstin: obj.taxSnapshot.customerGstin || '',
          customerStateCode: obj.taxSnapshot.customerStateCode || '',
          totalTaxableValue: roundMoney(obj.taxSnapshot.totalTaxableValue || 0),
          totalCgst: roundMoney(obj.taxSnapshot.totalCgst || 0),
          totalSgst: roundMoney(obj.taxSnapshot.totalSgst || 0),
          totalIgst: roundMoney(obj.taxSnapshot.totalIgst || 0),
          totalTax: roundMoney(obj.taxSnapshot.totalTax || 0),
          grandTotal: roundMoney(obj.taxSnapshot.grandTotal ?? obj.total),
        }
      : null,
    paymentMethod: obj.paymentMethod,
    paymentStatus: obj.paymentStatus || 'PAID',
    status: obj.status || 'COMPLETED',
    currency: obj.currency || null,
    customerId: obj.customerId ? String(obj.customerId) : null,
    customerSnapshot: {
      name: snapshotName,
      phone: snapshotPhone,
      email: snapshotEmail,
      address: snapshotAddress,
      gstin: snapshotGstin,
      stateCode: snapshotStateCode,
    },
    customerName: snapshotName,
    customerPhone: snapshotPhone,
    note: obj.note || '',
    saleDate: obj.saleDate || obj.createdAt,
    createdBy,
    createdAt: obj.createdAt,
  };
};

/**
 * Compute live today's sales summary & recent sales (revenue only — never labeled as profit).
 */
const computeSalesSummary = async () => {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

  const [todayAgg, recentDocs] = await Promise.all([
    Sale.aggregate([
      {
        $match: {
          status: 'COMPLETED',
          saleDate: { $gte: startOfToday, $lte: endOfToday },
        },
      },
      {
        $group: {
          _id: null,
          todaySalesTotal: { $sum: { $ifNull: ['$total', 0] } },
          todaySalesCount: { $sum: 1 },
          todayUnitsSold: {
            $sum: {
              $reduce: {
                input: { $ifNull: ['$items', []] },
                initialValue: 0,
                in: { $add: ['$$value', { $ifNull: ['$$this.quantity', 0] }] },
              },
            },
          },
        },
      },
    ]),
    Sale.find({ status: 'COMPLETED' })
      .sort({ saleDate: -1, createdAt: -1 })
      .limit(5)
      .populate('createdBy', 'username email'),
  ]);

  const row = todayAgg[0] || {};
  return {
    todaySalesTotal: roundMoney(row.todaySalesTotal || 0),
    todaySalesCount: row.todaySalesCount || 0,
    todayUnitsSold: row.todayUnitsSold || 0,
    recentSales: Array.isArray(recentDocs) ? recentDocs.map(serializeSale) : [],
  };
};

/**
 * POST /api/sales
 * Atomically validates products & stock, creates an immutable Sale invoice,
 * deducts product quantities, and appends SALE StockTransaction ledger records.
 */
const createSale = async (req, res, next) => {
  try {
    const {
      items: rawItems,
      discount: rawDiscount = 0,
      paymentMethod: rawPaymentMethod,
      customerId: rawCustomerId = null,
      customerName: rawCustomerName = '',
      customerPhone: rawCustomerPhone = '',
      placeOfSupplyStateCode: rawPlaceOfSupply = '',
      note: rawNote = '',
      clientRequestId: rawClientRequestId,
    } = req.body || {};

    // 1. Validate cart items
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'At least one product is required to complete a sale.',
      });
    }

    const mergedItemsMap = new Map();
    for (const rawItem of rawItems) {
      const pid = String(rawItem?.productId || '').trim();
      if (!isValidObjectId(pid)) {
        return res.status(400).json({
          success: false,
          error: 'InvalidProductId',
          message: 'One or more sale items have an invalid product ID.',
        });
      }

      const qty = Number(rawItem?.quantity);
      if (!Number.isFinite(qty) || !Number.isInteger(qty) || qty < 1) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Each sale item quantity must be a positive whole number.',
        });
      }

      mergedItemsMap.set(pid, (mergedItemsMap.get(pid) || 0) + qty);
    }

    const requestedItems = Array.from(mergedItemsMap.entries()).map(([productId, quantity]) => ({
      productId,
      quantity,
    }));

    // 2. Validate payment method
    const paymentMethod = String(rawPaymentMethod || '').trim().toUpperCase();
    if (!PAYMENT_METHODS.includes(paymentMethod)) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: `Payment method must be one of: ${PAYMENT_METHODS.join(', ')}.`,
      });
    }

    // 3. Validate discount input
    const parsedDiscount = rawDiscount === '' || rawDiscount === null || rawDiscount === undefined
      ? 0
      : Number(rawDiscount);
    if (!Number.isFinite(parsedDiscount) || parsedDiscount < 0) {
      return res.status(400).json({
        success: false,
        error: 'InvalidDiscount',
        message: 'Discount must be a non-negative number.',
      });
    }
    const discount = roundMoney(parsedDiscount);

    // 4. Validate optional customerId & strings
    const requestedCustomerId =
      rawCustomerId !== null && rawCustomerId !== undefined && String(rawCustomerId).trim() !== ''
        ? String(rawCustomerId).trim()
        : null;
    if (requestedCustomerId && !isValidObjectId(requestedCustomerId)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidCustomerId',
        message: 'Invalid customer ID format.',
      });
    }

    const placeOfSupplyStateCode =
      typeof rawPlaceOfSupply === 'string' ? rawPlaceOfSupply.trim() : '';
    if (placeOfSupplyStateCode && !isValidStateCode(placeOfSupplyStateCode)) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: `Invalid place of supply state code "${placeOfSupplyStateCode}".`,
      });
    }

    const customerName = typeof rawCustomerName === 'string' ? rawCustomerName.trim() : '';
    const customerPhone = typeof rawCustomerPhone === 'string' ? rawCustomerPhone.trim() : '';
    const note = typeof rawNote === 'string' ? rawNote.trim() : '';

    if (customerName.length > 100) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'Customer name cannot exceed 100 characters.',
      });
    }
    if (customerPhone.length > 30) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'Customer phone cannot exceed 30 characters.',
      });
    }
    if (note.length > 500) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'Note cannot exceed 500 characters.',
      });
    }

    const clientRequestId =
      typeof rawClientRequestId === 'string' && rawClientRequestId.trim()
        ? rawClientRequestId.trim().slice(0, 120)
        : undefined;

    if (!ensureDbConnected(res)) return;

    const performedBy = req.user?._id || req.user?.id || null;
    const saleDate = new Date();

    const createdSale = await runInTransaction(async (session) => {
      // Idempotency check to prevent duplicate checkout submissions
      if (clientRequestId) {
        const duplicateSale = await Sale.findOne({ clientRequestId }).session(session);
        if (duplicateSale) {
          throw httpError(
            409,
            'DuplicateSubmission',
            `This sale was already completed under invoice ${duplicateSale.invoiceNumber}.`,
            { invoiceNumber: duplicateSale.invoiceNumber }
          );
        }
      }

      // Fetch authoritative products & validate availability
      const lineSnapshots = [];
      let subtotal = 0;

      for (const reqItem of requestedItems) {
        const product = await Product.findById(reqItem.productId).session(session);
        if (!product) {
          throw httpError(404, 'ProductNotFound', 'One of the selected products no longer exists.');
        }
        if (product.isArchived) {
          throw httpError(
            400,
            'ProductArchived',
            `"${product.name}" is archived and cannot be sold.`
          );
        }
        if ((product.quantity ?? 0) < reqItem.quantity) {
          throw httpError(
            409,
            'InsufficientStock',
            `Insufficient stock for "${product.name}". Available: ${product.quantity ?? 0}, requested: ${reqItem.quantity}.`
          );
        }

        const unitPrice = roundMoney(product.sellingPrice);
        const unitCost = roundMoney(product.costPrice);
        const lineTotal = roundMoney(unitPrice * reqItem.quantity);
        const lineCost = roundMoney(unitCost * reqItem.quantity);
        subtotal = roundMoney(subtotal + lineTotal);

        lineSnapshots.push({
          productId: product._id,
          name: product.name,
          sku: product.sku || null,
          category: product.category || '',
          quantity: reqItem.quantity,
          unitPrice,
          unitCost,
          lineTotal,
          lineCost,
          hsnSacCode: product.hsnSacCode || '',
          taxClassification: product.taxClassification || 'NON_GST',
          gstRate: product.gstRate !== undefined ? product.gstRate : null,
          taxPricingMode: product.taxPricingMode || 'INHERIT',
        });
      }

      if (discount > subtotal) {
        throw httpError(
          400,
          'InvalidDiscount',
          `Discount (${discount.toFixed(2)}) cannot exceed subtotal (${subtotal.toFixed(2)}).`
        );
      }

      const total = roundMoney(subtotal - discount);
      const invoiceNumber = await getNextInvoiceNumber(saleDate, session);

      // Atomically deduct stock for every item using conditional quantity guard
      const stockTransitions = [];
      for (const item of lineSnapshots) {
        const updatedProduct = await Product.findOneAndUpdate(
          {
            _id: item.productId,
            isArchived: { $ne: true },
            quantity: { $gte: item.quantity },
          },
          {
            $inc: { quantity: -item.quantity, alertRevision: 1 },
            $set: { notificationReconciliationPending: true },
          },
          { session, returnDocument: 'after' }
        );

        if (!updatedProduct) {
          throw httpError(
            409,
            'InsufficientStock',
            `Insufficient stock for "${item.name}". Inventory changed during checkout; please retry.`
          );
        }

        const newQty = updatedProduct.quantity;
        const prevQty = newQty + item.quantity;
        stockTransitions.push({
          productId: item.productId,
          previousQuantity: prevQty,
          changeAmount: -item.quantity,
          newQuantity: newQty,
        });
      }

      // Fetch authoritative customer record inside the transaction when linked
      let resolvedCustomerId = null;
      let resolvedCustomerSnapshot = {
        name: customerName,
        phone: customerPhone,
        email: '',
        address: '',
        gstin: '',
        stateCode: '',
      };

      if (requestedCustomerId) {
        const customerDoc = await Customer.findById(requestedCustomerId).session(session);
        if (!customerDoc) {
          throw httpError(404, 'CustomerNotFound', 'Selected customer no longer exists.');
        }
        if (customerDoc.isArchived) {
          throw httpError(
            400,
            'CustomerArchived',
            `Customer "${customerDoc.name}" is archived and cannot be linked to a new sale. Restore them or checkout as a walk-in.`
          );
        }
        resolvedCustomerId = customerDoc._id;
        resolvedCustomerSnapshot = {
          name: customerDoc.name || '',
          phone: customerDoc.phone || '',
          email: customerDoc.email || '',
          address: customerDoc.address || '',
          gstin: customerDoc.gstin || '',
          stateCode: customerDoc.stateCode || '',
        };
      }

      // Read authoritative store currency & tax settings inside the checkout transaction
      const settingsDoc = await Settings.findOne({ singletonKey: 'default' }).session(session);
      const saleCurrency = settingsDoc?.currency === 'USD' ? 'USD' : 'INR';
      const taxSettings = settingsDoc?.taxSettings || { gstEnabled: false, registrationType: 'NONE' };

      // Independently compute authoritative line & invoice GST snapshots (never trust frontend tax values)
      const taxResult = calculateSaleTaxes({
        items: lineSnapshots,
        discount,
        taxSettings,
        customerSnapshot: resolvedCustomerSnapshot,
        placeOfSupplyStateCode,
        fallbackShopName: settingsDoc?.shopName || 'Stockroom Boutique',
      });
      if (taxResult.error) {
        throw httpError(400, taxResult.errorType || 'TaxCalculationError', taxResult.error);
      }

      // Create immutable Sale invoice (keeps existing INV-YYYYMMDD-0001 numbering)
      const salePayload = {
        invoiceNumber,
        items: taxResult.items,
        subtotal: taxResult.subtotal,
        discount: taxResult.discount,
        total: taxResult.total,
        taxSnapshot: taxResult.taxSnapshot,
        paymentMethod,
        paymentStatus: 'PAID',
        status: 'COMPLETED',
        currency: saleCurrency,
        customerId: resolvedCustomerId,
        customerSnapshot: resolvedCustomerSnapshot,
        customerName: resolvedCustomerSnapshot.name,
        customerPhone: resolvedCustomerSnapshot.phone,
        note,
        saleDate,
        createdBy: performedBy,
      };
      if (clientRequestId) salePayload.clientRequestId = clientRequestId;

      const [saleDoc] = await Sale.create([salePayload], { session });

      // Append immutable SALE StockTransaction ledger entry for each item
      const txPayloads = stockTransitions.map((tr) => ({
        productId: tr.productId,
        transactionType: 'SALE',
        previousQuantity: tr.previousQuantity,
        changeAmount: tr.changeAmount,
        newQuantity: tr.newQuantity,
        reason: `Sale (${invoiceNumber})`,
        note: resolvedCustomerSnapshot.name
          ? `Sold to ${resolvedCustomerSnapshot.name} via ${paymentMethod}`
          : `Sold via ${paymentMethod}`,
        referenceType: 'SALE',
        saleId: saleDoc._id,
        invoiceNumber,
        performedBy,
      }));

      await StockTransaction.insertMany(txPayloads, { session });

      return saleDoc;
    });

    // Post-commit alert reconciliation only (SALES never create RESTOCKED notifications)
    try {
      const affectedProductIds = Array.from(
        new Set((createdSale.items || []).map((item) => String(item.productId)))
      );
      if (affectedProductIds.length > 0) {
        await notifications.safeReconcileProductAlerts(affectedProductIds, {
          source: 'SALE',
          referenceId: createdSale.invoiceNumber,
          allowNewAlerts: true,
        });
      }
    } catch (notifErr) {
      console.error('[Sale Post-Commit Notification Error]', notifErr?.message || 'Unknown error');
    }

    const populated = await Sale.findById(createdSale._id).populate('createdBy', 'username email');

    return res.status(201).json({
      success: true,
      message: `Sale completed! Invoice ${createdSale.invoiceNumber} created.`,
      data: serializeSale(populated || createdSale),
    });
  } catch (error) {
    if (error && error.code === 11000) {
      const dupField = Object.keys(error.keyPattern || error.keyValue || {})[0];
      if (dupField === 'clientRequestId') {
        return res.status(409).json({
          success: false,
          error: 'DuplicateSubmission',
          message: 'This sale has already been submitted.',
        });
      }
      return res.status(409).json({
        success: false,
        error: 'InvoiceNumberConflict',
        message: 'Invoice numbering conflicted with a concurrent checkout. Please retry.',
      });
    }
    if (error && error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.errorType || 'SaleError',
        message: error.message,
        ...(error.invoiceNumber ? { invoiceNumber: error.invoiceNumber } : {}),
      });
    }
    return next(error);
  }
};

/**
 * GET /api/sales
 * Lists completed sales with invoice/customer search, payment method & date filters, and pagination.
 */
const getSales = async (req, res, next) => {
  try {
    if (!ensureDbConnected(res)) return;

    const {
      search = '',
      paymentMethod = '',
      startDate = '',
      endDate = '',
      page: rawPage = DEFAULT_PAGE,
      limit: rawLimit = DEFAULT_LIMIT,
    } = req.query;

    const page = Math.max(1, parseInt(rawPage, 10) || DEFAULT_PAGE);
    const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(rawLimit, 10) || DEFAULT_LIMIT));
    const filter = {};

    const trimmedSearch = String(search).trim();
    if (trimmedSearch) {
      const rx = new RegExp(escapeRegex(trimmedSearch), 'i');
      filter.$or = [
        { invoiceNumber: rx },
        { customerName: rx },
        { customerPhone: rx },
        { 'customerSnapshot.name': rx },
        { 'customerSnapshot.phone': rx },
      ];
    }

    const normalizedMethod = String(paymentMethod).trim().toUpperCase();
    if (normalizedMethod && normalizedMethod !== 'ALL') {
      if (!PAYMENT_METHODS.includes(normalizedMethod)) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: `Invalid payment method filter. Allowed: ${PAYMENT_METHODS.join(', ')}.`,
        });
      }
      filter.paymentMethod = normalizedMethod;
    }

    if (startDate || endDate) {
      filter.saleDate = {};
      if (startDate) {
        const start = new Date(`${startDate}T00:00:00.000Z`);
        if (Number.isNaN(start.getTime())) {
          return res.status(400).json({
            success: false,
            error: 'ValidationError',
            message: 'Invalid startDate parameter.',
          });
        }
        filter.saleDate.$gte = start;
      }
      if (endDate) {
        const end = new Date(`${endDate}T23:59:59.999Z`);
        if (Number.isNaN(end.getTime())) {
          return res.status(400).json({
            success: false,
            error: 'ValidationError',
            message: 'Invalid endDate parameter.',
          });
        }
        filter.saleDate.$lte = end;
      }
    }

    const skip = (page - 1) * limit;
    const [total, docs] = await Promise.all([
      Sale.countDocuments(filter),
      Sale.find(filter)
        .sort({ saleDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('createdBy', 'username email'),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.status(200).json({
      success: true,
      data: docs.map(serializeSale),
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
 * GET /api/sales/summary
 * Returns live today's sales total (revenue), count, units sold, and recent sales.
 */
const getSalesSummary = async (req, res, next) => {
  try {
    if (!ensureDbConnected(res)) return;
    const summary = await computeSalesSummary();
    return res.status(200).json({
      success: true,
      data: summary,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/sales/:id
 * Returns full itemized invoice details for a single completed sale.
 */
const getSaleById = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidSaleId',
        message: 'Invalid sale ID format.',
      });
    }
    if (!ensureDbConnected(res)) return;

    const sale = await Sale.findById(id).populate('createdBy', 'username email');
    if (!sale) {
      return res.status(404).json({
        success: false,
        error: 'SaleNotFound',
        message: 'Sale invoice not found.',
      });
    }

    return res.status(200).json({
      success: true,
      data: serializeSale(sale),
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * Block edits and hard deletes to preserve financial & inventory audit integrity.
 */
const rejectSaleMutation = (req, res) =>
  res.status(405).json({
    success: false,
    error: 'SaleImmutable',
    message: 'Completed sales are immutable and cannot be edited or deleted.',
  });

module.exports = {
  createSale,
  getSales,
  getSalesSummary,
  getSaleById,
  rejectSaleMutation,
  computeSalesSummary,
  serializeSale,
  getNextInvoiceNumber,
};
