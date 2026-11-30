const mongoose = require('mongoose');
const { User, Category, Product, StockTransaction } = require('../models');

console.log('=== Running Phase 5 Schema Validation Tests ===\n');

let pass = 0;
let fail = 0;

function assert(condition, message) {
  if (condition) {
    console.log('  ✅ PASS:', message);
    pass++;
  } else {
    console.error('  ❌ FAIL:', message);
    fail++;
  }
}

// 1. User Model Tests
const validUser = new User({
  username: 'Rajesh Sharma',
  email: 'OWNER@STOCKROOM.COM',
  passwordHash: '$2a$10$X7yZ...dummyhashvalue'
});
const userErr = validUser.validateSync();
assert(!userErr, 'Valid User passes schema validation');
assert(validUser.email === 'owner@stockroom.com', 'User email lowercased automatically');

const invalidUser = new User({});
const invalidUserErr = invalidUser.validateSync();
assert(invalidUserErr && invalidUserErr.errors['email'], 'User requires email');
assert(invalidUserErr && invalidUserErr.errors['username'], 'User requires username');
assert(invalidUserErr && invalidUserErr.errors['passwordHash'], 'User requires passwordHash');

// 2. Category Model Tests
const validCat = new Category({
  name: 'Showpieces & Idols',
  description: 'Handcrafted idols'
});
const catErr = validCat.validateSync();
assert(!catErr, 'Valid Category passes validation');

const invalidCat = new Category({});
const invalidCatErr = invalidCat.validateSync();
assert(invalidCatErr && invalidCatErr.errors['name'], 'Category requires name');

// 3. Product Model Tests
const validProductWithoutSku = new Product({
  name: 'Brass Ganesha Idol 8-inch',
  category: 'Showpieces & Idols',
  quantity: 10,
  costPrice: 1200,
  sellingPrice: 2450
});
const prodNoSkuErr = validProductWithoutSku.validateSync();
assert(!prodNoSkuErr, 'Product without SKU is valid (SKU optional for artisan goods)');
assert(validProductWithoutSku.lowStockThreshold === 5, 'Default lowStockThreshold is 5');
assert(validProductWithoutSku.stockStatus === 'in-stock', 'Stock status virtual is in-stock');
assert(validProductWithoutSku.inventoryCostValue === 12000, 'inventoryCostValue calculated correctly (10 * 1200 = 12000)');
assert(validProductWithoutSku.estimatedSellingValue === 24500, 'estimatedSellingValue calculated correctly (10 * 2450 = 24500)');
assert(validProductWithoutSku.potentialGrossMargin === 12500, 'potentialGrossMargin calculated correctly (24500 - 12000 = 12500)');

// Test stockStatus transitions
const lowStockProd = new Product({
  name: 'Lotus Diffuser',
  category: 'Aroma',
  quantity: 3,
  costPrice: 100,
  sellingPrice: 200,
  lowStockThreshold: 5
});
assert(lowStockProd.stockStatus === 'low-stock', 'Product with qty <= threshold is low-stock');

const outOfStockProd = new Product({
  name: 'Lantern',
  category: 'Lamps',
  quantity: 0,
  costPrice: 100,
  sellingPrice: 200
});
assert(outOfStockProd.stockStatus === 'out-of-stock', 'Product with qty = 0 is out-of-stock');

// Test negative price and quantity validations
const invalidProduct = new Product({
  name: 'Invalid Item',
  category: 'Aroma',
  quantity: -1,
  costPrice: -50,
  sellingPrice: -100
});
const invProdErr = invalidProduct.validateSync();
assert(invProdErr && invProdErr.errors['quantity'], 'Negative quantity rejected');
assert(invProdErr && invProdErr.errors['costPrice'], 'Negative costPrice rejected');
assert(invProdErr && invProdErr.errors['sellingPrice'], 'Negative sellingPrice rejected');

// Test non-integer quantity
const floatQtyProd = new Product({
  name: 'Float Qty',
  category: 'Decor',
  quantity: 2.5,
  costPrice: 10,
  sellingPrice: 20
});
const floatErr = floatQtyProd.validateSync();
assert(floatErr && floatErr.errors['quantity'], 'Fractional quantity rejected (must be integer)');

// 4. StockTransaction Model Tests
const sampleId = new mongoose.Types.ObjectId();
const validTx = new StockTransaction({
  productId: sampleId,
  changeAmount: 5,
  previousQuantity: 10,
  newQuantity: 15,
  transactionType: 'STOCK_ADDED',
  reason: 'Supplier shipment'
});
const txErr = validTx.validateSync();
assert(!txErr, 'Valid StockTransaction passes validation');

const invalidTxType = new StockTransaction({
  productId: sampleId,
  changeAmount: 5,
  previousQuantity: 10,
  newQuantity: 15,
  transactionType: 'INVALID_TYPE'
});
const invTxErr = invalidTxType.validateSync();
assert(invTxErr && invTxErr.errors['transactionType'], 'Unrecognized transactionType rejected');

// 5. Index Verification
const productIndexes = Product.schema.indexes();
const hasTextIndex = productIndexes.some(([idx]) => idx.name === 'text' && idx.sku === 'text');
const hasCategoryQtyIndex = productIndexes.some(([idx]) => idx.category === 1 && idx.quantity === 1);
const hasSkuSparseIndex = productIndexes.some(([idx, opts]) => idx.sku === 1 && opts && opts.sparse === true);
assert(hasTextIndex, 'Product has text index on { name: text, sku: text }');
assert(hasCategoryQtyIndex, 'Product has compound index on { category: 1, quantity: 1 }');
assert(hasSkuSparseIndex, 'Product has sparse unique index on { sku: 1 }');

const txIndexes = StockTransaction.schema.indexes();
const hasTxCompoundIndex = txIndexes.some(([idx]) => idx.productId === 1 && idx.createdAt === -1);
assert(hasTxCompoundIndex, 'StockTransaction has compound index on { productId: 1, createdAt: -1 }');

console.log(`\n=== Final Test Results: ${pass} Passed, ${fail} Failed ===`);
process.exit(fail > 0 ? 1 : 0);
