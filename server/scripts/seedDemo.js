/**
 * Idempotent Fictional Demo Database Seeder (`stockroom_demo`).
 *
 * STRICT SAFETY SAFEGUARDS:
 * - Refuses to run unless an explicit target database name containing "demo" is supplied
 *   (via DEMO_MONGO_DB_NAME / MONGO_DB_NAME or the URI path).
 * - Refuses to run if either the URI path OR the effective dbName equals "stockroom".
 * - Refuses to run when NODE_ENV=production unless ALLOW_DEMO_SEED=true is explicitly set.
 * - Uses 100% fictional boutique gift & home décor sample records (no real customer data,
 *   no real phone numbers/GSTINs/emails, and no Cloudinary assets/secrets).
 * - Creates a demo viewer User with a random unguessable bcrypt hash (password login is
 *   also blocked by demoReadOnlyGuard when DEMO_MODE=true).
 */

const crypto = require('crypto');
const path = require('path');
const dotenv = require('dotenv');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');

const connectDB = require('../config/db');
const {
  User,
  Settings,
  Category,
  Product,
  Supplier,
  Customer,
  Purchase,
  Sale,
  Expense,
  StockTransaction,
  Notification,
} = require('../models');
const { buildInternalEan13 } = require('../utils/barcode');
const { getDemoUserEmail } = require('../middleware/demoModeMiddleware');

const FORBIDDEN_DB_NAMES = new Set(['stockroom', 'prod', 'production', 'admin', 'local', 'config']);

/**
 * Pure validator ensuring seedDemo.js can NEVER target production "stockroom"
 * or any ambiguous database.
 */
const validateDemoDatabaseTarget = (env = process.env) => {
  const isProd = env?.NODE_ENV === 'production';
  if (isProd && String(env?.ALLOW_DEMO_SEED || '').toLowerCase() !== 'true') {
    return {
      ok: false,
      reason: 'Refusing to seed demo data when NODE_ENV=production without explicit ALLOW_DEMO_SEED=true.',
    };
  }

  const rawUri = env?.DEMO_MONGO_URI || env?.MONGO_URI || '';
  if (!rawUri || !String(rawUri).trim()) {
    return { ok: false, reason: 'DEMO_MONGO_URI (or MONGO_URI) is required to seed the demo database.' };
  }

  const uri = String(rawUri).trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  const uriInfo = connectDB.inspectMongoUri(uri);
  if (!uriInfo || !uriInfo.valid) {
    return { ok: false, reason: 'Invalid MongoDB URI format (expected mongodb+srv:// or mongodb://).' };
  }

  const uriDbName = uriInfo.dbName ? uriInfo.dbName.trim().toLowerCase() : '';
  const explicitDbName = String(env?.DEMO_MONGO_DB_NAME || env?.MONGO_DB_NAME || '')
    .trim()
    .toLowerCase();

  // Never allow a URI pointing directly to the production "stockroom" database
  if (uriDbName && FORBIDDEN_DB_NAMES.has(uriDbName)) {
    return {
      ok: false,
      reason: `Refusing to run: URI path targets protected database "${uriDbName}".`,
    };
  }

  const targetDbName = explicitDbName || uriDbName;
  if (!targetDbName) {
    return {
      ok: false,
      reason: 'Refusing to run: no explicit demo database name specified (set DEMO_MONGO_DB_NAME=stockroom_demo).',
    };
  }

  if (FORBIDDEN_DB_NAMES.has(targetDbName)) {
    return {
      ok: false,
      reason: `Refusing to run: target database "${targetDbName}" is protected.`,
    };
  }

  if (!targetDbName.includes('demo')) {
    return {
      ok: false,
      reason: `Refusing to run: target database "${targetDbName}" must explicitly contain "demo" (e.g., stockroom_demo).`,
    };
  }

  return { ok: true, uri, dbName: targetDbName, uriHasDbName: Boolean(uriDbName) };
};

const daysAgo = (days) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(11, 30, 0, 0);
  return d;
};

async function seedDemo() {
  const target = validateDemoDatabaseTarget(process.env);
  if (!target.ok) {
    console.error(`❌ [Demo Seed Safety Abort] ${target.reason}`);
    process.exit(1);
  }

  console.log(`--- Stockroom Fictional Demo Seeder (target DB: ${target.dbName}) ---`);

  const connectOpts = { maxPoolSize: 5, serverSelectionTimeoutMS: 15000, dbName: target.dbName };
  await mongoose.connect(target.uri, connectOpts);

  try {
    // Double-check the actual connected database name after handshake
    const connectedDb = String(mongoose.connection.name || '').trim().toLowerCase();
    if (connectedDb !== target.dbName || FORBIDDEN_DB_NAMES.has(connectedDb) || !connectedDb.includes('demo')) {
      throw new Error(`Safety abort: connected to unexpected database "${connectedDb}".`);
    }

    await Promise.all([
      User.createIndexes(),
      Settings.createIndexes(),
      Category.createIndexes(),
      Product.createIndexes(),
      Supplier.createIndexes(),
      Customer.createIndexes(),
      Purchase.createIndexes(),
      Sale.createIndexes(),
      Expense.createIndexes(),
      StockTransaction.createIndexes(),
      Notification.createIndexes(),
    ]);

    // 1. Demo Viewer User (random unguessable password hash; password login blocked in DEMO_MODE)
    const demoEmail = getDemoUserEmail(process.env);
    let demoUser = await User.findOne({ email: demoEmail });
    if (!demoUser) {
      const randomSecret = crypto.randomBytes(32).toString('hex');
      const passwordHash = await bcrypt.hash(randomSecret, 10);
      demoUser = await User.create({
        username: 'Demo Viewer',
        email: demoEmail,
        passwordHash,
      });
    }

    // 2. Settings Singleton
    await Settings.findOneAndUpdate(
      { singletonKey: 'default' },
      {
        $setOnInsert: {
          singletonKey: 'default',
          shopName: 'Stockroom Demo Décor',
          storeAddress: '100 Sample Market Lane, Jaipur (Fictional Demo)',
          currency: 'INR',
          defaultLowStockThreshold: 5,
          defaultProductView: 'table',
          taxSettings: {
            gstEnabled: false,
            registrationType: 'NONE',
            legalBusinessName: '',
            gstin: '',
            businessStateCode: '',
            businessStateName: '',
            defaultPricingMode: 'INCLUSIVE',
            defaultTaxRate: null,
          },
          barcodeSettings: {
            defaultFormat: 'EAN13',
            defaultLabelSize: 'A4_24',
            showQrOnLabels: false,
            showSkuOnLabels: true,
            showPriceOnLabels: true,
          },
          notificationSettingsRevision: 0,
          notificationFenceNonce: 0,
          notificationSettings: {
            lowStockEnabled: true,
            outOfStockEnabled: true,
            restockEnabled: true,
            retentionDays: 90,
          },
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    );

    // 3. Categories (fictional boutique taxonomy)
    const categorySeed = [
      { name: 'Home Décor', description: 'Decorative idols, sculptures, and tabletop accents.' },
      { name: 'Candles & Aroma', description: 'Scented soy candles, diffusers, and incense holders.' },
      { name: 'Ceramicware', description: 'Hand-glazed vases, mugs, and planter bowls.' },
      { name: 'Lighting', description: 'Brass lamps, lanterns, and warm ambient fixtures.' },
      { name: 'Gift Sets', description: 'Curated festive hampers and ready-to-gift boxes.' },
    ];
    for (const cat of categorySeed) {
      await Category.findOneAndUpdate(
        { name: cat.name },
        { $setOnInsert: cat },
        { upsert: true, collation: { locale: 'en', strength: 2 } }
      );
    }

    // 4. Products (mix of in-stock, low-stock, out-of-stock, and 1 archived)
    const productSeed = [
      { name: 'Brass Diya Stand (Set of 2)', category: 'Home Décor', sku: 'DEMO-HD-01', barcode: buildInternalEan13(9001), barcodeFormat: 'EAN13', quantity: 24, costPrice: 320, sellingPrice: 599, lowStockThreshold: 6, description: 'Classic brushed brass table diya pair for festive décor.' },
      { name: 'Lotus Marble Tealight Holder', category: 'Home Décor', sku: 'DEMO-HD-02', barcode: buildInternalEan13(9002), barcodeFormat: 'EAN13', quantity: 4, costPrice: 210, sellingPrice: 449, lowStockThreshold: 5, description: 'Carved white marble petal holder for standard tealights.' },
      { name: 'Sandalwood Soy Candle Jar', category: 'Candles & Aroma', sku: 'DEMO-CA-01', barcode: buildInternalEan13(9003), barcodeFormat: 'EAN13', quantity: 18, costPrice: 180, sellingPrice: 399, lowStockThreshold: 5, description: 'Hand-poured 220g soy wax candle with sandalwood notes.' },
      { name: 'Ceramic Oil Diffuser Bowl', category: 'Candles & Aroma', sku: 'DEMO-CA-02', barcode: buildInternalEan13(9004), barcodeFormat: 'EAN13', quantity: 0, costPrice: 260, sellingPrice: 520, lowStockThreshold: 4, description: 'Matte terracotta-glaze essential oil warmer.' },
      { name: 'Jasmine Reed Diffuser 100ml', category: 'Candles & Aroma', sku: 'DEMO-CA-03', barcode: buildInternalEan13(9005), barcodeFormat: 'EAN13', quantity: 12, costPrice: 290, sellingPrice: 649, lowStockThreshold: 4, description: 'Amber glass bottle with 6 natural rattan reeds.' },
      { name: 'Speckled Bud Vase (Medium)', category: 'Ceramicware', sku: 'DEMO-CR-01', barcode: buildInternalEan13(9006), barcodeFormat: 'EAN13', quantity: 15, costPrice: 340, sellingPrice: 699, lowStockThreshold: 5, description: 'Wheel-thrown stoneware vase in warm ivory glaze.' },
      { name: 'Hand-Glazed Chai Mug Pair', category: 'Ceramicware', sku: 'DEMO-CR-02', barcode: buildInternalEan13(9007), barcodeFormat: 'EAN13', quantity: 22, costPrice: 280, sellingPrice: 549, lowStockThreshold: 6, description: 'Set of 2 microwave-safe ceramic mugs.' },
      { name: 'Sage Ceramic Planter Bowl', category: 'Ceramicware', sku: 'DEMO-CR-03', barcode: buildInternalEan13(9008), barcodeFormat: 'EAN13', quantity: 3, costPrice: 390, sellingPrice: 799, lowStockThreshold: 5, description: 'Indoor succulent bowl with matching drip saucer.' },
      { name: 'Antique Finish Table Lantern', category: 'Lighting', sku: 'DEMO-LT-01', barcode: buildInternalEan13(9009), barcodeFormat: 'EAN13', quantity: 9, costPrice: 680, sellingPrice: 1299, lowStockThreshold: 3, description: 'Perforated metal lantern casting warm ambient patterns.' },
      { name: 'Wooden Base Warm Lamp', category: 'Lighting', sku: 'DEMO-LT-02', barcode: buildInternalEan13(9010), barcodeFormat: 'EAN13', quantity: 7, costPrice: 820, sellingPrice: 1599, lowStockThreshold: 3, description: 'Linen shade desk lamp on seasoned mango wood stand.' },
      { name: 'Festive Joy Gift Hamper', category: 'Gift Sets', sku: 'DEMO-GS-01', barcode: buildInternalEan13(9011), barcodeFormat: 'EAN13', quantity: 10, costPrice: 750, sellingPrice: 1499, lowStockThreshold: 4, description: 'Includes soy candle, brass diya, and ribboned keepsake box.' },
      { name: 'Winter Ceramic Set (Archived)', category: 'Gift Sets', sku: 'DEMO-GS-OLD', barcode: buildInternalEan13(9012), barcodeFormat: 'EAN13', quantity: 0, costPrice: 500, sellingPrice: 999, lowStockThreshold: 3, description: 'Seasonal discontinued gift box.', isArchived: true, archivedAt: daysAgo(20) },
    ];

    const productBySku = new Map();
    for (const item of productSeed) {
      const doc = await Product.findOneAndUpdate(
        { sku: item.sku },
        {
          $setOnInsert: {
            ...item,
            imageUrl: null,
            imagePublicId: null,
            alertRevision: 1,
            lastReconciledRevision: 1,
            lastReconciledSettingsRevision: 0,
            notificationReconciliationPending: false,
          },
        },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
      );
      productBySku.set(item.sku, doc);
    }

    // 5. Suppliers (fictional)
    const supplierSeed = [
      { name: 'Jaipur Brass Collective (Demo)', contactPerson: 'Aarav Mehta', phone: '9000000101', email: 'brass-demo@example.invalid', address: 'Industrial Park, Jaipur (Sample)', notes: 'Primary metalware vendor for demo catalog.' },
      { name: 'Terracotta Studio Works (Demo)', contactPerson: 'Meera Nair', phone: '9000000102', email: 'ceramic-demo@example.invalid', address: 'Artisan Hub, Kochi (Sample)', notes: 'Ceramicware & aroma diffuser supplier.' },
    ];
    const suppliers = [];
    for (const s of supplierSeed) {
      const doc = await Supplier.findOneAndUpdate(
        { name: s.name },
        { $setOnInsert: s },
        { upsert: true, returnDocument: 'after', collation: { locale: 'en', strength: 2 } }
      );
      suppliers.push(doc);
    }

    // 6. Customers (fictional)
    const customerSeed = [
      { name: 'Ananya Verma (Demo)', phone: '9000000201', email: 'ananya-demo@example.invalid', address: 'Sample Residency, Pune', notes: 'Repeat festive shopper.' },
      { name: 'Rohan Kapoor (Demo)', phone: '9000000202', email: 'rohan-demo@example.invalid', address: 'Demo Heights, Bengaluru', notes: 'Prefers UPI checkout.' },
      { name: 'Kavya Iyer (Demo)', phone: '9000000203', email: 'kavya-demo@example.invalid', address: 'Example Lane, Chennai', notes: 'Interested in gift hampers.' },
    ];
    const customers = [];
    for (const c of customerSeed) {
      let doc = await Customer.findOne({ email: c.email });
      if (!doc) {
        doc = await Customer.create(c);
      }
      customers.push(doc);
    }

    // 7. Purchases (1 RECEIVED + 1 DRAFT)
    const pBrass = productBySku.get('DEMO-HD-01');
    const pCandle = productBySku.get('DEMO-CA-01');
    const pVase = productBySku.get('DEMO-CR-01');
    const pLantern = productBySku.get('DEMO-LT-01');
    const pPlanter = productBySku.get('DEMO-CR-03');
    const pDiffuser = productBySku.get('DEMO-CA-02');
    const pHamper = productBySku.get('DEMO-GS-01');

    const poReceivedNum = 'PO-DEMO-0001';
    if (!(await Purchase.findOne({ purchaseNumber: poReceivedNum }))) {
      await Purchase.create({
        purchaseNumber: poReceivedNum,
        supplierId: suppliers[0]._id,
        supplierSnapshot: {
          name: suppliers[0].name,
          contactPerson: suppliers[0].contactPerson,
          phone: suppliers[0].phone,
          email: suppliers[0].email,
        },
        referenceNumber: 'INV-SUP-DEMO-101',
        purchaseDate: daysAgo(12),
        status: 'RECEIVED',
        items: [
          {
            productId: pBrass._id,
            name: pBrass.name,
            sku: pBrass.sku,
            category: pBrass.category,
            quantity: 12,
            unitCost: 320,
            lineTotal: 3840,
            previousQuantity: 12,
            newQuantity: 24,
            previousCostPrice: 320,
            newCostPrice: 320,
          },
        ],
        totalUnits: 12,
        totalAmount: 3840,
        notes: 'Sample received stock purchase.',
        receivedAt: daysAgo(11),
        receivedBy: demoUser._id,
        createdBy: demoUser._id,
      });
    }

    const poDraftNum = 'PO-DEMO-0002';
    if (!(await Purchase.findOne({ purchaseNumber: poDraftNum }))) {
      await Purchase.create({
        purchaseNumber: poDraftNum,
        supplierId: suppliers[1]._id,
        supplierSnapshot: {
          name: suppliers[1].name,
          contactPerson: suppliers[1].contactPerson,
          phone: suppliers[1].phone,
          email: suppliers[1].email,
        },
        referenceNumber: '',
        purchaseDate: daysAgo(1),
        status: 'DRAFT',
        items: [
          {
            productId: pDiffuser._id,
            name: pDiffuser.name,
            sku: pDiffuser.sku,
            category: pDiffuser.category,
            quantity: 10,
            unitCost: 260,
            lineTotal: 2600,
          },
        ],
        totalUnits: 10,
        totalAmount: 2600,
        notes: 'Draft restock order for out-of-stock diffuser.',
        createdBy: demoUser._id,
      });
    }

    // 8. Sample Completed Sales (immutable INR currency snapshot)
    const saleSpecs = [
      { inv: 'INV-DEMO-0001', days: 9, method: 'UPI', customer: customers[0], discount: 0, items: [{ p: pBrass, qty: 2 }, { p: pCandle, qty: 2 }] },
      { inv: 'INV-DEMO-0002', days: 7, method: 'CARD', customer: customers[1], discount: 100, items: [{ p: pLantern, qty: 1 }, { p: pVase, qty: 1 }] },
      { inv: 'INV-DEMO-0003', days: 5, method: 'CASH', customer: null, discount: 0, items: [{ p: pCandle, qty: 3 }] },
      { inv: 'INV-DEMO-0004', days: 3, method: 'UPI', customer: customers[2], discount: 150, items: [{ p: pHamper, qty: 2 }] },
      { inv: 'INV-DEMO-0005', days: 1, method: 'CARD', customer: customers[0], discount: 0, items: [{ p: pVase, qty: 2 }, { p: pPlanter, qty: 1 }] },
    ];

    for (const s of saleSpecs) {
      if (await Sale.findOne({ invoiceNumber: s.inv })) continue;
      const items = s.items.map(({ p, qty }) => ({
        productId: p._id,
        name: p.name,
        sku: p.sku,
        category: p.category,
        quantity: qty,
        unitPrice: p.sellingPrice,
        unitCost: p.costPrice,
        lineTotal: qty * p.sellingPrice,
        lineCost: qty * p.costPrice,
      }));
      const subtotal = items.reduce((sum, i) => sum + i.lineTotal, 0);
      await Sale.create({
        invoiceNumber: s.inv,
        items,
        subtotal,
        discount: s.discount,
        total: subtotal - s.discount,
        paymentMethod: s.method,
        currency: 'INR',
        customerId: s.customer ? s.customer._id : null,
        customerSnapshot: s.customer
          ? { name: s.customer.name, phone: s.customer.phone, email: s.customer.email, address: s.customer.address }
          : { name: '', phone: '', email: '', address: '' },
        customerName: s.customer ? s.customer.name : '',
        customerPhone: s.customer ? s.customer.phone : '',
        note: 'Fictional sample invoice.',
        saleDate: daysAgo(s.days),
        createdBy: demoUser._id,
      });
    }

    // 9. Sample Operating Expenses (INR)
    const expenseSpecs = [
      { key: 'demo-exp-1', title: 'Shop Rent — Sample Month', category: 'Rent', amount: 18000, method: 'BANK_TRANSFER', days: 14 },
      { key: 'demo-exp-2', title: 'Electricity Utility Bill', category: 'Electricity', amount: 2450, method: 'UPI', days: 8 },
      { key: 'demo-exp-3', title: 'Gift Boxes & Ribbon Rolls', category: 'Packaging', amount: 1650, method: 'CARD', days: 6 },
      { key: 'demo-exp-4', title: 'Local Festive Flyer Print', category: 'Marketing', amount: 1200, method: 'CASH', days: 4 },
      { key: 'demo-exp-5', title: 'Display Shelf Polish', category: 'Maintenance', amount: 850, method: 'UPI', days: 2 },
    ];
    for (const exp of expenseSpecs) {
      if (await Expense.findOne({ clientRequestId: exp.key })) continue;
      await Expense.create({
        title: exp.title,
        description: 'Fictional operating expense for demo view.',
        category: exp.category,
        amount: exp.amount,
        currency: 'INR',
        expenseDate: daysAgo(exp.days),
        paymentMethod: exp.method,
        clientRequestId: exp.key,
        createdBy: demoUser._id,
      });
    }

    // 10. Sample Stock Transactions (only if empty so re-runs stay idempotent)
    if ((await StockTransaction.countDocuments()) === 0) {
      await StockTransaction.insertMany([
        {
          productId: pBrass._id,
          transactionType: 'OPENING_BALANCE',
          previousQuantity: 0,
          changeAmount: 12,
          newQuantity: 12,
          reason: 'Demo opening balance',
          performedBy: demoUser._id,
          createdAt: daysAgo(15),
        },
        {
          productId: pBrass._id,
          transactionType: 'PURCHASE',
          previousQuantity: 12,
          changeAmount: 12,
          newQuantity: 24,
          referenceType: 'PURCHASE',
          purchaseNumber: poReceivedNum,
          reason: 'Demo purchase received',
          performedBy: demoUser._id,
          createdAt: daysAgo(11),
        },
        {
          productId: pDiffuser._id,
          transactionType: 'OPENING_BALANCE',
          previousQuantity: 0,
          changeAmount: 2,
          newQuantity: 2,
          reason: 'Demo opening balance',
          performedBy: demoUser._id,
          createdAt: daysAgo(10),
        },
        {
          productId: pDiffuser._id,
          transactionType: 'STOCK_REMOVED',
          previousQuantity: 2,
          changeAmount: -2,
          newQuantity: 0,
          reason: 'Demo stock clearance',
          performedBy: demoUser._id,
          createdAt: daysAgo(3),
        },
      ]);
    }

    // 11. Sample Notifications (1 active critical, 1 active warning, 1 read restocked)
    if ((await Notification.countDocuments({ productId: pDiffuser._id, isActive: true })) === 0) {
      await Notification.create({
        recipientUserId: null,
        type: 'OUT_OF_STOCK',
        severity: 'critical',
        title: `Out of stock: ${pDiffuser.name}`,
        message: `${pDiffuser.name} (${pDiffuser.sku}) has reached 0 units. Consider receiving the draft restock order.`,
        productId: pDiffuser._id,
        productSnapshot: { name: pDiffuser.name, sku: pDiffuser.sku, category: pDiffuser.category, quantity: 0, lowStockThreshold: pDiffuser.lowStockThreshold },
        source: 'STOCK_ADJUSTMENT',
        actionUrl: `/products?productId=${pDiffuser._id}`,
        isRead: false,
        isActive: true,
        expiresAt: null,
      });
    }
    if ((await Notification.countDocuments({ productId: pPlanter._id, isActive: true })) === 0) {
      await Notification.create({
        recipientUserId: null,
        type: 'LOW_STOCK',
        severity: 'warning',
        title: `Low stock: ${pPlanter.name}`,
        message: `${pPlanter.name} (${pPlanter.sku}) has 3 units left (threshold: ${pPlanter.lowStockThreshold}).`,
        productId: pPlanter._id,
        productSnapshot: { name: pPlanter.name, sku: pPlanter.sku, category: pPlanter.category, quantity: 3, lowStockThreshold: pPlanter.lowStockThreshold },
        source: 'SALE',
        actionUrl: `/products?productId=${pPlanter._id}`,
        isRead: false,
        isActive: true,
        expiresAt: null,
      });
    }
    const restockKey = `demo-restock:${pBrass._id}`;
    if (!(await Notification.findOne({ eventKey: restockKey }))) {
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 90);
      await Notification.create({
        recipientUserId: null,
        type: 'RESTOCKED',
        severity: 'info',
        title: `Restocked: ${pBrass.name}`,
        message: `${pBrass.name} was replenished from 12 to 24 units via ${poReceivedNum}.`,
        productId: pBrass._id,
        productSnapshot: { name: pBrass.name, sku: pBrass.sku, category: pBrass.category, quantity: 24, previousQuantity: 12, lowStockThreshold: pBrass.lowStockThreshold },
        source: 'PURCHASE',
        referenceId: poReceivedNum,
        actionUrl: `/products?productId=${pBrass._id}`,
        isRead: true,
        readAt: daysAgo(10),
        isActive: false,
        eventKey: restockKey,
        expiresAt,
      });
    }

    console.log('✅ [Success] Fictional demo database seeded cleanly.');
    console.log(`   Demo user: ${demoEmail} (no password login allowed in DEMO_MODE)`);
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  dotenv.config({ path: path.resolve(__dirname, '../.env') });
  seedDemo().catch((err) => {
    console.error('❌ [Demo Seed Failed]:', connectDB.sanitizeErrorMessage(err?.message || err));
    process.exit(1);
  });
}

module.exports = {
  FORBIDDEN_DB_NAMES,
  validateDemoDatabaseTarget,
  seedDemo,
};
