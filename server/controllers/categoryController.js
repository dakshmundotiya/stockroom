const mongoose = require('mongoose');
const { Category, Product } = require('../models');
const notifications = require('../utils/notifications');

// Bounded inline reconciliation cap for large category renames.
// Products beyond this limit already have notificationReconciliationPending=true
// set atomically and are drained safely by the indexed RECOVERY_WORKER in chunks.
const MAX_INLINE_CATEGORY_RECONCILE = 250;

/**
 * Utility to escape special characters for RegExp matching
 */
const escapeRegex = (string) => {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

/**
 * Detect whether an error specifically indicates lack of replica set / transaction support
 */
const isTransactionsUnsupportedError = (err) => {
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  const name = err.name || '';
  return (
    msg.includes('transaction numbers are only allowed on a replica set member or mongos') ||
    msg.includes('replica set') ||
    msg.includes('transactions are not supported') ||
    msg.includes('no replica set') ||
    msg.includes('must be connected to a replica set') ||
    name === 'MongoNotConnectedError' ||
    err.code === 20 ||
    err.codeName === 'IllegalOperation'
  );
};

/**
 * GET /api/categories
 * Returns all merchandise categories with live product count
 */
const getCategories = async (req, res, next) => {
  try {
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        success: false,
        error: 'DatabaseUnavailable',
        message: 'Database is unavailable. Please verify MongoDB Atlas connection.',
      });
    }

    // 1. Fetch categories sorted alphabetically by name
    const categories = await Category.find().sort({ name: 1 }).lean();

    // 2. Aggregate active (non-archived) product counts grouped by category name
    const counts = await Product.aggregate([
      { $match: { isArchived: { $ne: true } } },
      { $group: { _id: '$category', count: { $sum: 1 } } },
    ]);

    const countMap = {};
    counts.forEach((item) => {
      if (item._id) {
        countMap[item._id] = item.count;
      }
    });

    // 3. Format response with attached productCount
    const data = categories.map((cat) => ({
      id: cat._id.toString(),
      _id: cat._id.toString(),
      name: cat.name,
      description: cat.description || '',
      productCount: countMap[cat.name] || 0,
      createdAt: cat.createdAt,
      updatedAt: cat.updatedAt,
    }));

    res.status(200).json({
      success: true,
      count: data.length,
      data,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/categories/:id
 * Returns a single category by ID with associated product count
 */
const getCategoryById = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidIdError',
        message: `Invalid category ID format: "${id}".`,
      });
    }

    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        success: false,
        error: 'DatabaseUnavailable',
        message: 'Database is unavailable. Please verify MongoDB Atlas connection.',
      });
    }

    const category = await Category.findById(id).lean();

    if (!category) {
      return res.status(404).json({
        success: false,
        error: 'CategoryNotFound',
        message: `Category with ID "${id}" was not found.`,
      });
    }

    const productCount = await Product.countDocuments({ category: category.name, isArchived: { $ne: true } });

    res.status(200).json({
      success: true,
      data: {
        id: category._id.toString(),
        _id: category._id.toString(),
        name: category.name,
        description: category.description || '',
        productCount,
        createdAt: category.createdAt,
        updatedAt: category.updatedAt,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/categories
 * Creates a new merchandise category
 */
const createCategory = async (req, res, next) => {
  try {
    const { name, description } = req.body;

    // Validate name
    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'Category name is required and cannot be empty.',
      });
    }

    const trimmedName = name.trim();

    if (trimmedName.length < 2) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'Category name must be at least 2 characters long.',
      });
    }

    if (trimmedName.length > 60) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'Category name cannot exceed 60 characters.',
      });
    }

    // Validate description if provided
    let cleanDescription = '';
    if (description !== undefined && description !== null) {
      if (typeof description !== 'string') {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Category description must be a string.',
        });
      }
      cleanDescription = description.trim();
      if (cleanDescription.length > 300) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Category description cannot exceed 300 characters.',
        });
      }
    }

    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        success: false,
        error: 'DatabaseUnavailable',
        message: 'Database is unavailable. Please verify MongoDB Atlas connection.',
      });
    }

    // Check case-insensitive duplicate matching collection index collation
    let existing = null;
    const collationQuery = Category.findOne({ name: trimmedName });
    if (collationQuery && typeof collationQuery.collation === 'function') {
      try {
        existing = await collationQuery.collation({ locale: 'en', strength: 2 });
      } catch (collatErr) {
        existing = null;
      }
    }
    if (!existing) {
      existing = await Category.findOne({
        name: { $regex: new RegExp(`^${escapeRegex(trimmedName)}$`, 'i') },
      });
    }

    if (existing) {
      return res.status(400).json({
        success: false,
        error: 'DuplicateCategory',
        message: `A category named "${trimmedName}" already exists.`,
      });
    }

    const category = await Category.create({
      name: trimmedName,
      description: cleanDescription,
    });

    res.status(201).json({
      success: true,
      message: `Category "${category.name}" created successfully.`,
      data: {
        id: category._id.toString(),
        _id: category._id.toString(),
        name: category.name,
        description: category.description,
        productCount: 0,
        createdAt: category.createdAt,
        updatedAt: category.updatedAt,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/categories/:id
 * Updates an existing category (name, description) and renames referencing products
 */
const updateCategory = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, description } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidIdError',
        message: `Invalid category ID format: "${id}".`,
      });
    }

    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        success: false,
        error: 'DatabaseUnavailable',
        message: 'Database is unavailable. Please verify MongoDB Atlas connection.',
      });
    }

    const category = await Category.findById(id);

    if (!category) {
      return res.status(404).json({
        success: false,
        error: 'CategoryNotFound',
        message: `Category with ID "${id}" was not found.`,
      });
    }

    const oldName = category.name;
    const oldDescription = category.description || '';
    let nameChanged = false;
    let targetName = oldName;

    // Validate new name if provided
    if (name !== undefined) {
      if (typeof name !== 'string' || name.trim().length === 0) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Category name cannot be empty.',
        });
      }

      const trimmedName = name.trim();

      if (trimmedName.length < 2) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Category name must be at least 2 characters long.',
        });
      }

      if (trimmedName.length > 60) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Category name cannot exceed 60 characters.',
        });
      }

      // Check if name is changing
      if (trimmedName.toLowerCase() !== oldName.toLowerCase()) {
        let duplicate = null;
        const collationQuery = Category.findOne({ _id: { $ne: id }, name: trimmedName });
        if (collationQuery && typeof collationQuery.collation === 'function') {
          try {
            duplicate = await collationQuery.collation({ locale: 'en', strength: 2 });
          } catch (collatErr) {
            duplicate = null;
          }
        }
        if (!duplicate) {
          duplicate = await Category.findOne({
            _id: { $ne: id },
            name: { $regex: new RegExp(`^${escapeRegex(trimmedName)}$`, 'i') },
          });
        }

        if (duplicate) {
          return res.status(400).json({
            success: false,
            error: 'DuplicateCategory',
            message: `A category named "${trimmedName}" already exists.`,
          });
        }

        nameChanged = true;
        targetName = trimmedName;
      } else if (trimmedName !== oldName) {
        // Casing change only (e.g. "aroma" -> "Aroma")
        nameChanged = true;
        targetName = trimmedName;
      }
    }

    // Validate description if provided
    if (description !== undefined && description !== null) {
      if (typeof description !== 'string') {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Category description must be a string.',
        });
      }
      const cleanDesc = description.trim();
      if (cleanDesc.length > 300) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Category description cannot exceed 300 characters.',
        });
      }
      category.description = cleanDesc;
    }

    if (nameChanged) {
      category.name = targetName;
    }

    // Atomic rename consistency: Use MongoDB transaction when replica set is available.
    // Fall back to compensating rollback ONLY if the deployment specifically does not support transactions.
    let session = null;
    let isTransactionActive = false;

    if (mongoose.connection && mongoose.connection.client && typeof mongoose.connection.client.startSession === 'function') {
      try {
        session = await mongoose.startSession();
        session.startTransaction();
        isTransactionActive = true;
      } catch (sessionErr) {
        if (session) {
          try {
            session.endSession();
          } catch (endErr) {
            // ignore cleanup error
          }
          session = null;
        }

        // Check if error specifically indicates unsupported transaction numbers / replica set
        if (isTransactionsUnsupportedError(sessionErr)) {
          isTransactionActive = false;
        } else {
          // Genuine database connection / network error: abort immediately without fallback
          throw sessionErr;
        }
      }
    } else {
      isTransactionActive = false;
    }

    let affectedProductIds = [];

    try {
      // 1. Save Category document
      if (isTransactionActive) {
        await category.save({ session });
      } else {
        await category.save();
      }

      // 2. Cascade rename + revision/pending flags to all associated Product documents
      if (nameChanged) {
        const productUpdateDoc = {
          $set: {
            category: targetName,
            notificationReconciliationPending: true,
          },
          $inc: { alertRevision: 1 },
        };

        const captureAffectedIds = async () => {
          // Capture deterministic bounded affected IDs BEFORE updateMany (while still matching oldName)
          let idQuery = Product.find({ category: oldName })
            .select('_id')
            .sort({ _id: 1 })
            .limit(MAX_INLINE_CATEGORY_RECONCILE);
          if (isTransactionActive && idQuery && typeof idQuery.session === 'function') {
            idQuery = idQuery.session(session);
          }
          const matchedDocs =
            idQuery && typeof idQuery.lean === 'function' ? await idQuery.lean() : await idQuery;
          return (Array.isArray(matchedDocs) ? matchedDocs : [])
            .map((d) => String(d._id || d.id))
            .filter(Boolean);
        };

        if (isTransactionActive) {
          affectedProductIds = await captureAffectedIds();
          await Product.updateMany(
            { category: oldName },
            productUpdateDoc,
            { session }
          );
        } else {
          try {
            affectedProductIds = await captureAffectedIds();
            await Product.updateMany(
              { category: oldName },
              productUpdateDoc
            );
          } catch (cascadeError) {
            // Compensating Rollback: Revert category name and description
            try {
              await Category.findByIdAndUpdate(id, {
                name: oldName,
                description: oldDescription,
              });
              throw new Error(
                `Failed to cascade category rename to associated products: ${cascadeError.message}. Category rename has been rolled back.`
              );
            } catch (rollbackError) {
              console.error('CRITICAL: Compensating rollback failed after product update failure:', rollbackError);
              throw new Error(
                `Failed to cascade category rename (${cascadeError.message}) AND compensating rollback failed: ${rollbackError.message}. Database may be in an inconsistent state.`
              );
            }
          }
        }
      }

      // 3. Commit transaction if active
      if (isTransactionActive) {
        await session.commitTransaction();
      }
    } catch (saveError) {
      if (isTransactionActive && session) {
        try {
          await session.abortTransaction();
        } catch (abortErr) {
          console.error('Error aborting transaction:', abortErr);
        }
      }
      throw saveError;
    } finally {
      if (session) {
        try {
          session.endSession();
        } catch (endErr) {
          console.error('Error ending transaction session:', endErr);
        }
      }
    }

    // 4. Post-commit chunked reconciliation (only after successful rename commit)
    // Any overflow products beyond MAX_INLINE_CATEGORY_RECONCILE remain pending for RECOVERY_WORKER.
    if (nameChanged && affectedProductIds.length > 0) {
      try {
        await notifications.safeReconcileProductAlerts(affectedProductIds, {
          source: 'CATEGORY_RENAME',
          referenceId: String(category._id),
          allowNewAlerts: true,
        });
      } catch (notifErr) {
        console.error('[Category Rename Post-Commit Notification Error]', notifErr?.message || 'Unknown error');
      }
    }

    const productCount = await Product.countDocuments({ category: category.name, isArchived: { $ne: true } });

    res.status(200).json({
      success: true,
      message: `Category "${category.name}" updated successfully.`,
      data: {
        id: category._id.toString(),
        _id: category._id.toString(),
        name: category.name,
        description: category.description,
        productCount,
        createdAt: category.createdAt,
        updatedAt: category.updatedAt,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/categories/:id
 * Deletes an unused category. Blocks deletion with HTTP 409 if products are assigned.
 */
const deleteCategory = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidIdError',
        message: `Invalid category ID format: "${id}".`,
      });
    }

    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        success: false,
        error: 'DatabaseUnavailable',
        message: 'Database is unavailable. Please verify MongoDB Atlas connection.',
      });
    }

    const category = await Category.findById(id);

    if (!category) {
      return res.status(404).json({
        success: false,
        error: 'CategoryNotFound',
        message: `Category with ID "${id}" was not found.`,
      });
    }

    // Referential integrity guard: Check if active products use this category
    const productCount = await Product.countDocuments({ category: category.name, isArchived: { $ne: true } });

    if (productCount > 0) {
      return res.status(409).json({
        success: false,
        error: 'CategoryInUse',
        message: `Cannot delete category "${category.name}" because it is currently assigned to ${productCount} active product(s). Please reassign or remove those products before deleting this category.`,
        productCount,
      });
    }

    // Safe to delete since productCount is 0
    await Category.findByIdAndDelete(id);

    res.status(200).json({
      success: true,
      message: `Category "${category.name}" deleted successfully.`,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getCategories,
  getCategoryById,
  createCategory,
  updateCategory,
  deleteCategory,
};
