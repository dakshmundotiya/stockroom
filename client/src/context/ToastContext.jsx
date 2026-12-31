import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import Toast from '../components/common/Toast';

const ToastContext = createContext(null);

export const ToastProvider = ({ children }) => {
  const [toasts, setToasts] = useState([]);
  const lastSessionToastRef = useRef(0);
  const lastDemoToastRef = useRef(0);

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(({ title, message, type = 'info', duration = 4000 }) => {
    const id = Date.now().toString() + Math.random().toString(36).substring(2, 5);
    const newToast = { id, title, message, type };

    setToasts((prev) => [...prev, newToast]);

    if (duration > 0) {
      setTimeout(() => {
        removeToast(id);
      }, duration);
    }

    return id;
  }, [removeToast]);

  // Surface one clear warning toast when an active session expires mid-session
  useEffect(() => {
    const handleSessionExpired = (event) => {
      const now = Date.now();
      if (now - lastSessionToastRef.current < 5000) return;
      lastSessionToastRef.current = now;
      addToast({
        type: 'warning',
        title: 'Session Expired',
        message: event?.detail?.message || 'Your session has expired. Please sign in again.',
        duration: 5000,
      });
    };

    window.addEventListener('stockroom:session-expired', handleSessionExpired);
    return () => window.removeEventListener('stockroom:session-expired', handleSessionExpired);
  }, [addToast]);

  // Surface a clear warning toast when a write action is blocked in read-only demo mode
  useEffect(() => {
    const handleDemoReadOnly = (event) => {
      const now = Date.now();
      if (now - lastDemoToastRef.current < 2000) return;
      lastDemoToastRef.current = now;
      addToast({
        type: 'warning',
        title: 'Read-Only Demo',
        message: event?.detail?.message || 'This is a read-only demo. Changes cannot be saved.',
        duration: 4500,
      });
    };

    window.addEventListener('stockroom:demo-readonly', handleDemoReadOnly);
    return () => window.removeEventListener('stockroom:demo-readonly', handleDemoReadOnly);
  }, [addToast]);

  return (
    <ToastContext.Provider value={{ addToast, removeToast }}>
      {children}
      {/* Toast viewport container */}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none"
      >
        {toasts.map((toast) => (
          <Toast
            key={toast.id}
            {...toast}
            onDismiss={removeToast}
          />
        ))}
      </div>
    </ToastContext.Provider>
  );
};

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
};

export default ToastContext;
