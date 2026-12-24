const mongoose = require('mongoose');

const MAX_TX_RETRIES = 4;

const isTransientTransactionError = (error) => {
  if (!error) return false;
  if (typeof error.hasErrorLabel === 'function' && error.hasErrorLabel('TransientTransactionError')) {
    return true;
  }
  if (Array.isArray(error.errorLabels) && error.errorLabels.includes('TransientTransactionError')) {
    return true;
  }
  // MongoDB WriteConflict error code
  return error.code === 112;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Execute a callback inside a strict MongoDB transaction session.
 * Automatically retries short-lived WriteConflict / TransientTransactionError conflicts
 * (e.g., concurrent POS checkouts updating the invoice counter) without ever falling back
 * to non-transactional multi-step writes.
 */
const runInTransaction = async (work, maxRetries = MAX_TX_RETRIES) => {
  let attempt = 0;

  while (true) {
    let session = null;

    try {
      session = await mongoose.startSession();
      session.startTransaction();
    } catch (sessionError) {
      if (session) {
        try {
          session.endSession();
        } catch {
          // ignore cleanup failure
        }
      }
      const err = new Error(
        `Atomic database transaction could not be started: ${sessionError.message || 'Transaction unavailable.'}`
      );
      err.statusCode = 503;
      err.errorType = 'TransactionUnavailable';
      throw err;
    }

    try {
      const result = await work(session);
      await session.commitTransaction();
      return result;
    } catch (error) {
      try {
        await session.abortTransaction();
      } catch (abortError) {
        console.error('Error aborting MongoDB transaction:', abortError.message);
      }

      if (isTransientTransactionError(error) && attempt < maxRetries) {
        attempt += 1;
        await sleep(25 * attempt + Math.floor(Math.random() * 40));
        continue;
      }

      throw error;
    } finally {
      try {
        session.endSession();
      } catch (endError) {
        console.error('Error ending MongoDB session:', endError.message);
      }
    }
  }
};

module.exports = {
  runInTransaction,
  isTransientTransactionError,
};
