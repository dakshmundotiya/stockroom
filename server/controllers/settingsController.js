const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { Settings, User, Sale } = require('../models');
const { validateTaxSettings } = require('../utils/tax');
const { DEFAULT_BARCODE_SETTINGS, validateBarcodeSettings } = require('../utils/barcode');

const DEFAULT_TAX_SETTINGS = {
  gstEnabled: false,
  registrationType: 'NONE',
  legalBusinessName: '',
  gstin: '',
  businessStateCode: '',
  businessStateName: '',
  defaultPricingMode: 'INCLUSIVE',
  defaultTaxRate: null,
};

const DEFAULT_SETTINGS = {
  shopName: 'Stockroom Boutique',
  storeAddress: '',
  currency: 'INR',
  defaultLowStockThreshold: 5,
  defaultProductView: 'table',
  taxSettings: DEFAULT_TAX_SETTINGS,
  barcodeSettings: DEFAULT_BARCODE_SETTINGS,
};

const VALID_CURRENCIES = ['INR', 'USD'];
const VALID_VIEWS = ['table', 'grid'];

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

const serializeTaxSettings = (tax) => ({
  gstEnabled: Boolean(tax?.gstEnabled),
  registrationType: tax?.registrationType || 'NONE',
  legalBusinessName: tax?.legalBusinessName || '',
  gstin: tax?.gstin || '',
  businessStateCode: tax?.businessStateCode || '',
  businessStateName: tax?.businessStateName || '',
  defaultPricingMode: tax?.defaultPricingMode || 'INCLUSIVE',
  defaultTaxRate: tax?.defaultTaxRate !== undefined ? tax.defaultTaxRate : null,
});

const serializeBarcodeSettings = (bc) => ({
  defaultFormat: bc?.defaultFormat || DEFAULT_BARCODE_SETTINGS.defaultFormat,
  defaultLabelSize: bc?.defaultLabelSize || DEFAULT_BARCODE_SETTINGS.defaultLabelSize,
  showQrOnLabels:
    bc?.showQrOnLabels !== undefined
      ? Boolean(bc.showQrOnLabels)
      : DEFAULT_BARCODE_SETTINGS.showQrOnLabels,
  showSkuOnLabels:
    bc?.showSkuOnLabels !== undefined
      ? Boolean(bc.showSkuOnLabels)
      : DEFAULT_BARCODE_SETTINGS.showSkuOnLabels,
  showPriceOnLabels:
    bc?.showPriceOnLabels !== undefined
      ? Boolean(bc.showPriceOnLabels)
      : DEFAULT_BARCODE_SETTINGS.showPriceOnLabels,
});

const serializeSettings = (doc) => {
  if (!doc) {
    return {
      ...DEFAULT_SETTINGS,
      taxSettings: { ...DEFAULT_TAX_SETTINGS },
      barcodeSettings: { ...DEFAULT_BARCODE_SETTINGS },
      updatedAt: null,
    };
  }
  return {
    shopName: doc.shopName || DEFAULT_SETTINGS.shopName,
    storeAddress: doc.storeAddress || '',
    currency: doc.currency || DEFAULT_SETTINGS.currency,
    defaultLowStockThreshold: doc.defaultLowStockThreshold ?? DEFAULT_SETTINGS.defaultLowStockThreshold,
    defaultProductView: doc.defaultProductView || DEFAULT_SETTINGS.defaultProductView,
    taxSettings: serializeTaxSettings(doc.taxSettings),
    barcodeSettings: serializeBarcodeSettings(doc.barcodeSettings),
    updatedAt: doc.updatedAt || null,
  };
};

/**
 * GET /api/settings
 * Returns store settings singleton (falls back to safe defaults if not yet saved).
 */
const getSettings = async (req, res, next) => {
  try {
    if (!ensureDbConnected(res)) return;
    const settings = await Settings.findOne({ singletonKey: 'default' });
    res.status(200).json({
      success: true,
      data: serializeSettings(settings),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/settings
 * Validates and persists store settings in MongoDB.
 */
const updateSettings = async (req, res, next) => {
  try {
    const {
      shopName,
      storeAddress,
      currency,
      defaultLowStockThreshold,
      defaultProductView,
      taxSettings,
      barcodeSettings,
    } = req.body || {};

    const updates = {};

    if (shopName !== undefined) {
      if (typeof shopName !== 'string' || shopName.trim().length < 2 || shopName.trim().length > 100) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Shop name must be between 2 and 100 characters.',
        });
      }
      updates.shopName = shopName.trim();
    }

    if (storeAddress !== undefined) {
      if (storeAddress !== null && typeof storeAddress !== 'string') {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Store address must be a string.',
        });
      }
      const cleanAddress = storeAddress ? storeAddress.trim() : '';
      if (cleanAddress.length > 300) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Store address cannot exceed 300 characters.',
        });
      }
      updates.storeAddress = cleanAddress;
    }

    if (currency !== undefined) {
      const normalizedCurrency = String(currency).trim().toUpperCase();
      if (!VALID_CURRENCIES.includes(normalizedCurrency)) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: `Currency must be one of: ${VALID_CURRENCIES.join(', ')}.`,
        });
      }
      updates.currency = normalizedCurrency;
    }

    if (defaultLowStockThreshold !== undefined) {
      const num = Number(defaultLowStockThreshold);
      if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1 || num > 1000) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Default low-stock threshold must be a whole number between 1 and 1000.',
        });
      }
      updates.defaultLowStockThreshold = num;
    }

    if (defaultProductView !== undefined) {
      const normalizedView = String(defaultProductView).trim().toLowerCase();
      if (!VALID_VIEWS.includes(normalizedView)) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: `Default product view must be one of: ${VALID_VIEWS.join(', ')}.`,
        });
      }
      updates.defaultProductView = normalizedView;
    }

    if (!ensureDbConnected(res)) return;

    let existingSettings = null;
    if (updates.currency !== undefined || taxSettings !== undefined || barcodeSettings !== undefined) {
      existingSettings = await Settings.findOne({ singletonKey: 'default' });
    }

    // Validate barcode & label printing preferences
    if (barcodeSettings !== undefined) {
      if (!barcodeSettings || typeof barcodeSettings !== 'object' || Array.isArray(barcodeSettings)) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'barcodeSettings must be an object.',
        });
      }
      const bcCheck = validateBarcodeSettings(
        barcodeSettings,
        existingSettings?.barcodeSettings || DEFAULT_BARCODE_SETTINGS
      );
      if (bcCheck.error) {
        return res.status(400).json({
          success: false,
          error: 'InvalidBarcodeSettings',
          message: bcCheck.error,
        });
      }
      updates.barcodeSettings = bcCheck.value;
    }

    // Validate & enforce pre-enable requirements for GST business settings
    if (taxSettings !== undefined) {
      if (!taxSettings || typeof taxSettings !== 'object' || Array.isArray(taxSettings)) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'taxSettings must be an object.',
        });
      }
      const fallbackShopName =
        updates.shopName || existingSettings?.shopName || DEFAULT_SETTINGS.shopName;
      const taxCheck = validateTaxSettings(
        taxSettings,
        existingSettings?.taxSettings || DEFAULT_TAX_SETTINGS,
        fallbackShopName
      );
      if (taxCheck.error) {
        return res.status(400).json({
          success: false,
          error: 'InvalidTaxSettings',
          message: taxCheck.error,
        });
      }
      updates.taxSettings = taxCheck.value;
    }

    // Guard against changing store currency while historical sales lack a currency snapshot
    if (updates.currency !== undefined) {
      const currentCurrency = existingSettings?.currency || DEFAULT_SETTINGS.currency;

      if (updates.currency !== currentCurrency) {
        const unclassifiedCount = await Sale.countDocuments({
          $or: [{ currency: { $exists: false } }, { currency: null }],
        });

        if (unclassifiedCount > 0) {
          return res.status(409).json({
            success: false,
            error: 'UnclassifiedHistoricalSales',
            unclassifiedSalesCount: unclassifiedCount,
            message: `Cannot change store currency from ${currentCurrency} to ${updates.currency} while ${unclassifiedCount} historical ${unclassifiedCount === 1 ? 'sale has' : 'sales have'} no recorded currency snapshot. Please explicitly confirm and classify historical sales first.`,
          });
        }
      }
    }

    const updated = await Settings.findOneAndUpdate(
      { singletonKey: 'default' },
      { $set: updates, $setOnInsert: { singletonKey: 'default' } },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    );

    res.status(200).json({
      success: true,
      message: 'Settings saved successfully.',
      data: serializeSettings(updated),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/settings/account
 * Updates authenticated owner display name and/or password (requires currentPassword for password changes).
 */
const updateAccount = async (req, res, next) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { username, currentPassword, newPassword, confirmPassword } = req.body || {};

    if (!userId) {
      return res.status(401).json({
        success: false,
        error: 'AuthenticationRequired',
        message: 'Authentication required.',
      });
    }

    const wantsPasswordChange = Boolean(newPassword || confirmPassword || currentPassword);

    if (username !== undefined) {
      if (typeof username !== 'string' || username.trim().length < 2 || username.trim().length > 50) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Owner name must be between 2 and 50 characters.',
        });
      }
    }

    if (wantsPasswordChange) {
      if (!currentPassword || typeof currentPassword !== 'string') {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Current password is required to set a new password.',
        });
      }
      if (!newPassword || typeof newPassword !== 'string' || newPassword.length < 8) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'New password must be at least 8 characters long.',
        });
      }
      if (newPassword !== confirmPassword) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'New password and confirmation do not match.',
        });
      }
    }

    if (!ensureDbConnected(res)) return;

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'UserNotFound',
        message: 'Owner account not found.',
      });
    }

    if (username !== undefined) {
      user.username = username.trim();
    }

    let passwordChanged = false;
    if (wantsPasswordChange) {
      const validCurrent = await bcrypt.compare(currentPassword, user.passwordHash);
      if (!validCurrent) {
        return res.status(401).json({
          success: false,
          error: 'InvalidPassword',
          message: 'Current password is incorrect.',
        });
      }
      user.passwordHash = await bcrypt.hash(newPassword, 10);
      passwordChanged = true;
    }

    await user.save();

    res.status(200).json({
      success: true,
      message: passwordChanged
        ? 'Account profile and password updated successfully.'
        : 'Account profile updated successfully.',
      user: {
        id: String(user._id),
        email: user.email,
        username: user.username,
      },
      passwordChanged,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getSettings,
  updateSettings,
  updateAccount,
  DEFAULT_SETTINGS,
  serializeSettings,
};
