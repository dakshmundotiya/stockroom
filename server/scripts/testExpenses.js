const http = require('http');
const mongoose = require('mongoose');

// Isolated test environment (NO live MongoDB calls)
process.env.JWT_SECRET = 'test_secret_for_expenses_suite_1234567890';
process.env.JWT_EXPIRES_IN = '1h';
process.env.COOKIE_NAME = 'stockroom_token';

const app = require('../app');
const { Expense, Sale, Settings } = require('../models');
const expenseController = require('../controllers/expenseController');
const { evaluateNetOperatingProfit, computeProfitReport } = require('../utils/profit');
const { parseDateRange } = require('../utils/dateRange');

let pass = 0;
let fail = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  PASS: ${message}`);
    pass++;
  } else {
    console.error(`  FAIL: ${message}`);
    fail++;
  }
}

function createMockRes() {
  return {
    statusCode: 200,
    responseData: null,
    status(code) { this.statusCode = code; return this; },
    json(data) { this.responseData = data; return this; },
  };
}

function request(server, method, path) {
  return new Promise((resolve, reject) => {
    const { port } = server.address();
    const req = http.request({ hostname: '127.0.0.1', port, path, method }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => { resolve({ status: res.statusCode }); });
    });
    req.on('error', reject);
    req.end();
  });
}

async function runExpenseTests() {
  console.log('=== Starting Phase 18 Expenses & Profit Tracking Test Suite ===\n');

  const server = app.listen(0);
  const origReadyState = mongoose.connection.readyState;
  const origSettingsFindOne = Settings.findOne;
  const origCreate = Expense.create;
  const origFindById = Expense.findById;
  const origFindOne = Expense.findOne;
  const origFindOneAndUpdate = Expense.findOneAndUpdate;
  const origFindByIdAndUpdate = Expense.findByIdAndUpdate;
  const origDistinct = Expense.distinct;
  const origExpAgg = Expense.aggregate;
  const origSaleAgg = Sale.aggregate;

  try {
    // -------------------------------------------------------------
    // Test Group 1: Auth Protection
    // -------------------------------------------------------------
    console.log('[Test Group 1: Auth Protection]');
    const fakeId = new mongoose.Types.ObjectId();
    for (const [m, p] of [
      ['GET', '/api/expenses'],
      ['GET', '/api/expenses/categories'],
      ['GET', '/api/expenses/summary'],
      ['POST', '/api/expenses'],
      ['GET', `/api/expenses/${fakeId}`],
      ['PUT', `/api/expenses/${fakeId}`],
      ['DELETE', `/api/expenses/${fakeId}`],
      ['POST', `/api/expenses/${fakeId}/restore`],
      ['GET', '/api/reports/profit'],
    ]) {
      const r = await request(server, m, p);
      assert(r.status === 401, `Unauthenticated ${m} ${p} returns 401`);
    }

    // -------------------------------------------------------------
    // Test Group 2: Schema Validation & Defaults
    // -------------------------------------------------------------
    console.log('\n[Test Group 2: Schema Validation & Defaults]');
    assert(Expense.DEFAULT_CATEGORIES.length === 9, 'Defines exactly 9 default preset categories');

    const negExp = new Expense({ title: 'Rent', category: 'Rent', amount: -100, paymentMethod: 'CASH' });
    let negErr = null;
    try { await negExp.validate(); } catch (e) { negErr = e; }
    assert(Boolean(negErr?.errors?.amount), 'Schema rejects negative amount');

    const zeroExp = new Expense({ title: 'Rent', category: 'Rent', amount: 0, paymentMethod: 'CASH' });
    let zeroErr = null;
    try { await zeroExp.validate(); } catch (e) { zeroErr = e; }
    assert(Boolean(zeroErr?.errors?.amount), 'Schema rejects zero amount');

    const badCurExp = new Expense({ title: 'Rent', category: 'Rent', amount: 100, currency: 'EUR', paymentMethod: 'CASH' });
    let badCurErr = null;
    try { await badCurExp.validate(); } catch (e) { badCurErr = e; }
    assert(Boolean(badCurErr?.errors?.currency), 'Schema rejects unsupported currency');

    // Mock connected state
    Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });
    const userId = new mongoose.Types.ObjectId();
    Settings.findOne = () => ({ lean: async () => ({ currency: 'INR' }) });

    const store = [];
    const wrapPop = (doc) => ({
      populate() { return this; },
      select() { return this; },
      then(resolve, reject) { Promise.resolve(doc).then(resolve, reject); },
    });

    Expense.findOne = (filter = {}) => {
      const found = store.find((d) => {
        if (filter.clientRequestId && d.clientRequestId !== filter.clientRequestId) return false;
        return true;
      }) || null;
      return wrapPop(found);
    };
    Expense.findById = (id) => {
      const found = store.find((d) => String(d._id) === String(id)) || null;
      return wrapPop(found);
    };
    Expense.create = async (data) => {
      const doc = {
        _id: new mongoose.Types.ObjectId(),
        ...data,
        isArchived: false,
        archivedAt: null,
        editHistory: Array.isArray(data.editHistory) ? [...data.editHistory] : [],
        createdAt: new Date('2026-12-25T10:00:00.000Z'),
        updatedAt: new Date('2026-12-25T10:00:00.000Z'),
      };
      store.push(doc);
      return doc;
    };
    Expense.findOneAndUpdate = (filter, update) => {
      const found = store.find((d) => String(d._id) === String(filter._id));
      if (!found) return wrapPop(null);
      if (filter.isArchived?.$ne === true && found.isArchived === true) return wrapPop(null);
      if (filter.updatedAt && new Date(found.updatedAt).getTime() !== new Date(filter.updatedAt).getTime()) {
        return wrapPop(null);
      }
      if (update.$set) Object.assign(found, update.$set);
      if (update.$push?.editHistory) {
        found.editHistory = [...(found.editHistory || []), update.$push.editHistory];
      }
      found.updatedAt = new Date(found.updatedAt.getTime() + 1000);
      return wrapPop(found);
    };
    Expense.findByIdAndUpdate = (id, update) => {
      const found = store.find((d) => String(d._id) === String(id));
      if (!found) return wrapPop(null);
      if (update.$set) Object.assign(found, update.$set);
      found.updatedAt = new Date(found.updatedAt.getTime() + 1000);
      return wrapPop(found);
    };
    Expense.distinct = async () => ['Rent', 'Festival Decor'];

    // -------------------------------------------------------------
    // Test Group 3: CRUD, Validation, Idempotency & Custom Categories
    // -------------------------------------------------------------
    console.log('\n[Test Group 3: CRUD, Validation, Idempotency & Audit History]');
    const catRes = createMockRes();
    await expenseController.getExpenseCategories({}, catRes, () => {});
    assert(
      catRes.statusCode === 200 &&
        catRes.responseData.data.categories.includes('Rent') &&
        catRes.responseData.data.categories.includes('Festival Decor'),
      'GET /api/expenses/categories merges 9 defaults with custom categories'
    );

    // Reject invalid values
    const badAmtRes = createMockRes();
    await expenseController.createExpense(
      { user: { _id: userId }, body: { title: 'Test', category: 'Rent', amount: -50, paymentMethod: 'CASH' } },
      badAmtRes, () => {}
    );
    assert(badAmtRes.statusCode === 400, 'Rejects negative expense amount with 400');

    const badDateRes = createMockRes();
    await expenseController.createExpense(
      { user: { _id: userId }, body: { title: 'Test', category: 'Rent', amount: 100, expenseDate: '2026-02-31', paymentMethod: 'CASH' } },
      badDateRes, () => {}
    );
    assert(badDateRes.statusCode === 400, 'Rejects impossible calendar date (2026-02-31) with 400');

    // Valid future date + attempt to spoof currency & editHistory
    const cRes = createMockRes();
    await expenseController.createExpense(
      {
        user: { _id: userId },
        body: {
          title: 'Advance Shop Rent',
          category: 'Festival Decor',
          amount: 15000.456,
          currency: 'USD', // MUST be ignored in favor of Settings.currency (INR)
          editHistory: [{ field: 'spoofed' }], // MUST be ignored
          expenseDate: '2027-01-15',
          paymentMethod: 'BANK_TRANSFER',
          clientRequestId: 'req-exp-1',
        },
      },
      cRes, () => {}
    );
    const exp1 = cRes.responseData.data;
    assert(
      cRes.statusCode === 201 &&
        exp1.amount === 15000.46 &&
        exp1.currency === 'INR' &&
        exp1.editHistory.length === 0 &&
        exp1.createdBy.id === String(userId),
      'Create snaps server currency (INR), rounds amount, allows future date, ignores spoofed editHistory'
    );

    // Duplicate clientRequestId rejected
    const dupRes = createMockRes();
    await expenseController.createExpense(
      {
        user: { _id: userId },
        body: {
          title: 'Advance Shop Rent',
          category: 'Rent',
          amount: 15000,
          paymentMethod: 'BANK_TRANSFER',
          clientRequestId: 'req-exp-1',
        },
      },
      dupRes, () => {}
    );
    assert(dupRes.statusCode === 409 && dupRes.responseData.error === 'DuplicateSubmission', 'Duplicate clientRequestId returns 409');

    // Update tracked financial fields -> appends editHistory; ignores client editHistory overwrite
    const editor2 = new mongoose.Types.ObjectId();
    const uRes = createMockRes();
    await expenseController.updateExpense(
      {
        params: { id: exp1.id },
        user: { _id: editor2 },
        body: {
          amount: 16500,
          category: 'Rent',
          expenseDate: '2027-01-20',
          editHistory: [], // MUST be ignored
          currency: 'USD', // MUST be ignored
          expectedUpdatedAt: exp1.updatedAt,
        },
      },
      uRes, () => {}
    );
    const updated1 = uRes.responseData.data;
    assert(
      uRes.statusCode === 200 &&
        updated1.currency === 'INR' &&
        updated1.editHistory.length === 1 &&
        updated1.editHistory[0].changes.length === 3 &&
        updated1.editHistory[0].editedBy.id === String(editor2),
      'Update appends audit entry for amount/category/expenseDate & blocks client overwrite of editHistory/currency'
    );

    // Stale expectedUpdatedAt rejected with 409 Conflict
    const staleRes = createMockRes();
    await expenseController.updateExpense(
      {
        params: { id: exp1.id },
        user: { _id: userId },
        body: { amount: 17000, expectedUpdatedAt: exp1.updatedAt },
      },
      staleRes, () => {}
    );
    assert(staleRes.statusCode === 409 && staleRes.responseData.error === 'ExpenseConflict', 'Stale optimistic concurrency edit rejected with 409');

    // Archive preserves editHistory & blocks editing
    const archRes = createMockRes();
    await expenseController.archiveExpense({ params: { id: exp1.id }, user: { _id: userId } }, archRes, () => {});
    assert(
      archRes.statusCode === 200 &&
        archRes.responseData.data.isArchived === true &&
        archRes.responseData.data.editHistory.length === 1,
      'Archive sets isArchived/archivedBy and preserves editHistory'
    );

    const editArchRes = createMockRes();
    await expenseController.updateExpense(
      { params: { id: exp1.id }, user: { _id: userId }, body: { amount: 999 } },
      editArchRes, () => {}
    );
    assert(editArchRes.statusCode === 400 && editArchRes.responseData.error === 'ExpenseArchived', 'Cannot edit archived expense');

    // Restore preserves editHistory
    const restRes = createMockRes();
    await expenseController.restoreExpense({ params: { id: exp1.id }, user: { _id: userId } }, restRes, () => {});
    assert(
      restRes.statusCode === 200 &&
        restRes.responseData.data.isArchived === false &&
        restRes.responseData.data.editHistory.length === 1,
      'Restore reactivates expense and preserves editHistory'
    );

    // -------------------------------------------------------------
    // Test Group 4: Profit Math & Strict Currency Separation
    // -------------------------------------------------------------
    console.log('\n[Test Group 4: Profit Calculations & Mixed-Currency Safety]');
    const singleCurEval = evaluateNetOperatingProfit(
      { revenue: 9000, cogs: 5000, grossProfit: 4000, discounts: 1000, subtotal: 10000, salesCount: 3 },
      [{ currency: 'INR', total: 1500, count: 2, categories: [], paymentMethods: [] }],
      'INR'
    );
    assert(
      singleCurEval.combinedProfitSafe === true &&
        singleCurEval.hasMixedCurrencies === false &&
        singleCurEval.netOperatingProfit === 2500 &&
        singleCurEval.netMarginPct === 27.8,
      'Single-currency profit computes Revenue(9000) - COGS(5000) - Expenses(1500) = 2500 (27.8%)'
    );

    const mixedEval = evaluateNetOperatingProfit(
      { revenue: 9000, cogs: 5000, grossProfit: 4000, discounts: 0, subtotal: 9000, salesCount: 2 },
      [
        { currency: 'INR', total: 1500, count: 1, categories: [], paymentMethods: [] },
        { currency: 'USD', total: 20, count: 1, categories: [], paymentMethods: [] },
      ],
      'INR'
    );
    assert(
      mixedEval.hasMixedCurrencies === true &&
        mixedEval.combinedProfitSafe === false &&
        mixedEval.netOperatingProfit === null &&
        mixedEval.operatingExpenses === null &&
        mixedEval.expensesByCurrency.length === 2,
      'Mixed INR+USD expenses NEVER sum together — returns combinedProfitSafe=false & null net profit'
    );

    const zeroRevEval = evaluateNetOperatingProfit(
      { revenue: 0, cogs: 0, grossProfit: 0, discounts: 0, subtotal: 0, salesCount: 0 },
      [{ currency: 'INR', total: 800, count: 1, categories: [], paymentMethods: [] }],
      'INR'
    );
    assert(
      zeroRevEval.netOperatingProfit === -800 && zeroRevEval.netMarginPct === 0,
      'Zero revenue with positive expenses yields negative Net Operating Profit (-800) and safe 0% margin'
    );

    // Unclassified legacy sales must NOT be folded into INR totals & must suppress combined profit
    const unclassEval = evaluateNetOperatingProfit(
      [
        { currency: 'INR', salesCount: 1, subtotal: 1000, discounts: 0, revenue: 1000, cogs: 600, grossProfit: 400, grossMarginPct: 40 },
        { currency: 'UNSPECIFIED', salesCount: 4, subtotal: 23499, discounts: 99, revenue: 23400, cogs: 12150, grossProfit: 11250, grossMarginPct: 48.1 },
      ],
      [{ currency: 'INR', total: 100, count: 1, categories: [], paymentMethods: [] }],
      'INR'
    );
    assert(
      unclassEval.integrityStatus === 'UNSPECIFIED_SALES' &&
        unclassEval.hasUnclassifiedSales === true &&
        unclassEval.combinedProfitSafe === false &&
        unclassEval.revenue === 1000 &&
        unclassEval.cogs === 600 &&
        unclassEval.grossProfit === 400 &&
        unclassEval.unclassifiedSales.salesCount === 4 &&
        unclassEval.unclassifiedSales.revenue === 23400 &&
        unclassEval.netOperatingProfit === null,
      'UNSPECIFIED legacy sales stay excluded from INR totals & suppress combined Net Operating Profit'
    );

    // Period merging test: sales-only period & expense-only period
    Sale.aggregate = async (pipeline) => {
      const hasDateGroup = pipeline.some((s) => s.$group && s.$group._id && s.$group._id.period);
      if (hasDateGroup) {
        return [{ _id: { period: '2026-11', currency: 'INR' }, salesCount: 2, subtotal: 1000, discounts: 100, revenue: 900, cogs: 500 }];
      }
      return [{ _id: 'INR', salesCount: 2, subtotal: 1000, discounts: 100, revenue: 900, cogs: 500 }];
    };
    Expense.aggregate = async (pipeline) => {
      const isSeries = pipeline.some((s) => s.$group && s.$group._id && s.$group._id.period);
      if (isSeries) {
        return [{ _id: { period: '2026-12', currency: 'INR' }, total: 300, count: 1 }];
      }
      if (pipeline.some((s) => s.$group && s.$group._id && s.$group._id.category)) {
        return [{ _id: { currency: 'INR', category: 'Rent' }, total: 300, count: 1 }];
      }
      if (pipeline.some((s) => s.$group && s.$group._id && s.$group._id.paymentMethod)) {
        return [{ _id: { currency: 'INR', paymentMethod: 'UPI' }, total: 300, count: 1 }];
      }
      return [{ _id: 'INR', total: 300, count: 1 }];
    };

    const rep = await computeProfitReport({
      range: parseDateRange({ startDate: '2026-11-01', endDate: '2026-12-31', tzOffset: '-330' }),
      groupBy: 'month',
    });
    assert(
      rep.timeSeries.length === 2 &&
        rep.timeSeries[0].period === '2026-11' &&
        rep.timeSeries[0].netOperatingProfit === 400 &&
        rep.timeSeries[1].period === '2026-12' &&
        rep.timeSeries[1].netOperatingProfit === -300 &&
        rep.summary.netOperatingProfit === 100,
      'computeProfitReport merges sales-only (2026-11: +400) & expense-only (2026-12: -300) periods accurately'
    );
  } finally {
    Object.defineProperty(mongoose.connection, 'readyState', { value: origReadyState, configurable: true });
    Settings.findOne = origSettingsFindOne;
    Expense.create = origCreate;
    Expense.findById = origFindById;
    Expense.findOne = origFindOne;
    Expense.findOneAndUpdate = origFindOneAndUpdate;
    Expense.findByIdAndUpdate = origFindByIdAndUpdate;
    Expense.distinct = origDistinct;
    Expense.aggregate = origExpAgg;
    Sale.aggregate = origSaleAgg;
    server.close();
  }

  console.log(`\n=== Expenses & Profit Tracking Tests: ${pass} Passed, ${fail} Failed ===`);
  if (fail > 0) process.exit(1);
}

runExpenseTests().catch((err) => {
  console.error('Expense test suite crashed:', err);
  process.exit(1);
});
