const mongoose = require('mongoose');

/**
 * Execute a callback inside a strict MongoDB transaction session.
 * Never silently falls back to non-transactional multi-step writes.
 */
const runInTransaction = async (work) => {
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
    throw error;
  } finally {
    try {
      session.endSession();
    } catch (endError) {
      console.error('Error ending MongoDB session:', endError.message);
    }
  }
};

module.exports = {
  runInTransaction,
};
