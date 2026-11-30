const mongoose = require('mongoose');
const { User, Category, Product, StockTransaction } = require('../models');

async function runTests() {
  console.log('=== Running Phase 5 Schema Validation & Audit Tests ===\n');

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

  // -------------------------------------------------------------
  // 1. User Model & Username Uniqueness Audit
  // -------------------------------------------------------------
  console.log('[Audit Check 5: User model & credentials]');
  const validUser = new User({
    username: 'Rajesh Sharma',
    email: 'OWNER@STOCKROOM.COM',
    passwordHash: '$2a$10$X7yZ...dummyhashvalue'
  });
  let userErr = null;
  try {
    await validUser.validate();
  } catch (e) {
    userErr = e;
  }
  assert(!userErr, 'Valid User passes schema validation');
  assert(validUser.email === 'owner@stockroom.com', 'User email lowercased automatically');

  const invalidUser = new User({});
  let invalidUserErr = null;
  try {
    await invalidUser.validate();
  } catch (e) {
    invalidUserErr = e;
  }
  assert(invalidUserErr && invalidUserErr.errors['email'], 'User requires email');
  assert(invalidUserErr && invalidUserErr.errors['username'], 'User requires username');
  assert(invalidUserErr && invalidUserErr.errors['passwordHash'], 'User requires passwordHash');

  // Username uniqueness check
  const userIndexes = User.schema.indexes();
  const usernameIsUnique = userIndexes.some(([idx, opts]) => idx.username && opts && opts.unique);
  assert(!usernameIsUnique, 'Username is NOT uniquely indexed (email is the sole login credential; username is display name)');

  // -------------------------------------------------------------
  // 2. Category Model & Case-Insensitive Collation Audit
  // -------------------------------------------------------------
  console.log('\n[Audit Check 4: Category case-insensitive uniqueness]');
  const validCat = new Category({
    name: 'Showpieces & Idols',
    description: 'Handcrafted idols'
  });
  let catErr = null;
  try {
    await validCat.validate();
  } catch (e) {
    catErr = e;
  }
  assert(!catErr, 'Valid Category passes validation');

  const invalidCat = new Category({});
  let invalidCatErr = null;
  try {
    await invalidCat.validate();
  } catch (e) {
    invalidCatErr = e;
  }
  assert(invalidCatErr && invalidCatErr.errors['name'], 'Category requires name');

  // Check case-insensitive collation on Category index
  const catIndexes = Category.schema.indexes();
  const hasCaseInsensitiveCollation = catIndexes.some(
    ([idx, opts]) => idx.name === 1 && opts && opts.unique === true && opts.collation && opts.collation.strength === 2
  );
  assert(hasCaseInsensitiveCollation, 'Category schema enforces case-insensitive unique index via collation (strength: 2)');

  // -------------------------------------------------------------
  // 3. Product Model, SKU Sparse Index & Category Relationship Audit
  // -------------------------------------------------------------
  console.log('\n[Audit Check 1 & 3: Product Category relationship & Optional SKU safety]');
  const productWithoutSku = new Product({
    name: 'Brass Ganesha Idol 8-inch',
    category: 'Showpieces & Idols',
    quantity: 10,
    costPrice: 1200,
    sellingPrice: 2450
  });
  assert(productWithoutSku.sku === undefined, 'Omitted SKU defaults to undefined (not null or empty string)');

  const productWithEmptySku = new Product({
    name: 'Ceramic Diffuser',
    category: 'Aroma',
    sku: '   ',
    quantity: 5,
    costPrice: 200,
    sellingPrice: 400
  });
  assert(productWithEmptySku.sku === undefined, 'Empty/whitespace SKU string converted to undefined to prevent sparse unique collision');

  const productWithValidSku = new Product({
    name: 'Lamps Item',
    category: 'Lamps',
    sku: 'sku-lamp-01',
    quantity: 2,
    costPrice: 300,
    sellingPrice: 600
  });
  assert(productWithValidSku.sku === 'SKU-LAMP-01', 'Valid SKU is trimmed and uppercased');

  // Virtual category populate relationship check
  const categoryDetailsVirtual = Product.schema.virtuals['categoryDetails'];
  assert(
    Boolean(categoryDetailsVirtual && categoryDetailsVirtual.options.ref === 'Category'),
    'Product has categoryDetails virtual relationship referencing Category model'
  );

  // Stock calculation virtuals
  assert(productWithoutSku.stockStatus === 'in-stock', 'Stock status virtual is in-stock');
  assert(productWithoutSku.inventoryCostValue === 12000, 'inventoryCostValue calculated correctly (10 * 1200 = 12000)');
  assert(productWithoutSku.estimatedSellingValue === 24500, 'estimatedSellingValue calculated correctly (10 * 2450 = 24500)');
  assert(productWithoutSku.potentialGrossMargin === 12500, 'potentialGrossMargin calculated correctly (24500 - 12000 = 12500)');

  // Negative validations
  const invalidProduct = new Product({
    name: 'Invalid Item',
    category: 'Aroma',
    quantity: -1,
    costPrice: -50,
    sellingPrice: -100
  });
  let invProdErr = null;
  try {
    await invalidProduct.validate();
  } catch (e) {
    invProdErr = e;
  }
  assert(invProdErr && invProdErr.errors['quantity'], 'Negative quantity rejected');
  assert(invProdErr && invProdErr.errors['costPrice'], 'Negative costPrice rejected');
  assert(invProdErr && invProdErr.errors['sellingPrice'], 'Negative sellingPrice rejected');

  // -------------------------------------------------------------
  // 4. StockTransaction Consistency Audit
  // -------------------------------------------------------------
  console.log('\n[Audit Check 2: StockTransaction ADD, REMOVE, and SET consistency]');
  const sampleId = new mongoose.Types.ObjectId();

  // 4a. Valid STOCK_ADDED
  const addTx = new StockTransaction({
    productId: sampleId,
    changeAmount: 5,
    previousQuantity: 10,
    newQuantity: 15,
    transactionType: 'STOCK_ADDED',
    reason: 'Supplier shipment'
  });
  let addErr = null;
  try {
    await addTx.validate();
  } catch (e) {
    addErr = e;
  }
  assert(!addErr, 'STOCK_ADDED with valid math passes validation (10 + 5 = 15)');

  // 4b. Valid STOCK_REMOVED with signed changeAmount (-3)
  const removeTxSigned = new StockTransaction({
    productId: sampleId,
    changeAmount: -3,
    previousQuantity: 10,
    newQuantity: 7,
    transactionType: 'STOCK_REMOVED',
    reason: 'Damaged item'
  });
  let removeSignedErr = null;
  try {
    await removeTxSigned.validate();
  } catch (e) {
    removeSignedErr = e;
  }
  assert(!removeSignedErr, 'STOCK_REMOVED with signed changeAmount passes validation (10 + (-3) = 7)');

  // 4c. Valid STOCK_REMOVED with unsigned changeAmount (3) -> auto-normalized to -3
  const removeTxUnsigned = new StockTransaction({
    productId: sampleId,
    changeAmount: 3,
    previousQuantity: 10,
    newQuantity: 7,
    transactionType: 'STOCK_REMOVED',
    reason: 'Cash sale'
  });
  let removeUnsignedErr = null;
  try {
    await removeTxUnsigned.validate();
  } catch (e) {
    removeUnsignedErr = e;
  }
  assert(!removeUnsignedErr && removeTxUnsigned.changeAmount === -3, 'STOCK_REMOVED with unsigned magnitude (3) normalized to (-3) and passes');

  // 4d. Valid MANUAL_ADJUSTMENT (SET quantity)
  const setTx = new StockTransaction({
    productId: sampleId,
    changeAmount: -2,
    previousQuantity: 10,
    newQuantity: 8,
    transactionType: 'MANUAL_ADJUSTMENT',
    reason: 'Physical inventory audit'
  });
  let setErr = null;
  try {
    await setTx.validate();
  } catch (e) {
    setErr = e;
  }
  assert(!setErr, 'MANUAL_ADJUSTMENT passes validation (10 + (-2) = 8)');

  // 4e. Inconsistent calculation rejection
  const inconsistentTx = new StockTransaction({
    productId: sampleId,
    changeAmount: 5,
    previousQuantity: 10,
    newQuantity: 12, // 10 + 5 !== 12
    transactionType: 'STOCK_ADDED',
    reason: 'Corrupted payload'
  });
  let incErr = null;
  try {
    await inconsistentTx.validate();
  } catch (e) {
    incErr = e;
  }
  assert(Boolean(incErr && incErr.errors['newQuantity']), 'Inconsistent math (10 + 5 != 12) rejected by validation');

  // 4f. Directional sign checks
  const invalidAddTx = new StockTransaction({
    productId: sampleId,
    changeAmount: -5,
    previousQuantity: 10,
    newQuantity: 5,
    transactionType: 'STOCK_ADDED',
  });
  let invAddErr = null;
  try {
    await invalidAddTx.validate();
  } catch (e) {
    invAddErr = e;
  }
  assert(Boolean(invAddErr && invAddErr.errors['changeAmount']), 'STOCK_ADDED with negative changeAmount rejected');

  console.log(`\n=== Final Test Results: ${pass} Passed, ${fail} Failed ===`);
  process.exit(fail > 0 ? 1 : 0);
}

runTests();
