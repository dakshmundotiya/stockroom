import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Store, Lock, Mail, ArrowRight, AlertCircle, Eye } from 'lucide-react';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
import Card from '../components/common/Card';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';

export const LoginPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { addToast } = useToast();
  const { login, loginDemo, isAuthenticated, authConfig } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isDemoLoading, setIsDemoLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const showDemoButton = Boolean(authConfig?.demoEnabled || authConfig?.demoUrl);
  const isBusy = isLoading || isDemoLoading;

  // Destination after successful authentication
  const from = location.state?.from?.pathname || '/overview';

  // Redirect authenticated users away from /login
  useEffect(() => {
    if (isAuthenticated) {
      navigate(from, { replace: true });
    }
  }, [isAuthenticated, navigate, from]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isBusy) return;
    setErrorMessage('');

    if (!email || !password) {
      setErrorMessage('Please enter both email and password.');
      return;
    }

    try {
      setIsLoading(true);
      const data = await login(email, password);
      addToast({
        type: 'success',
        title: 'Authentication Successful',
        message: `Welcome back, ${data.user?.username || 'Owner'}!`,
      });
      navigate(from, { replace: true });
    } catch (err) {
      const serverMessage =
        err.response?.data?.message ||
        (err.code === 'ECONNABORTED'
          ? 'The request timed out. Please check your connection and try again.'
          : !err.response
            ? 'Unable to reach the server. Please check your connection and try again.'
            : 'Invalid email or password.');
      setErrorMessage(serverMessage);
      addToast({
        type: 'error',
        title: 'Login Failed',
        message: serverMessage,
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleTryDemo = async () => {
    if (isBusy) return;
    setErrorMessage('');

    // Production instance: redirect cleanly to the isolated demo service
    if (!authConfig?.demoEnabled && authConfig?.demoUrl) {
      window.location.assign(authConfig.demoUrl);
      return;
    }

    // Demo instance: start short-lived read-only demo session
    try {
      setIsDemoLoading(true);
      await loginDemo();
      addToast({
        type: 'info',
        title: 'Demo Mode Active',
        message: "You're exploring sample data. Changes are disabled.",
      });
      navigate(from, { replace: true });
    } catch (err) {
      const serverMessage =
        err.response?.data?.message ||
        (err.code === 'ECONNABORTED'
          ? 'The request timed out. Please check your connection and try again.'
          : !err.response
            ? 'Unable to reach the server. Please check your connection and try again.'
            : 'Unable to start demo mode right now.');
      setErrorMessage(serverMessage);
      addToast({
        type: 'error',
        title: 'Demo Unavailable',
        message: serverMessage,
      });
    } finally {
      setIsDemoLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface flex flex-col justify-center items-center p-4">
      <div className="w-full max-w-sm space-y-6">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="w-12 h-12 rounded-xl bg-primary-container text-white flex items-center justify-center shadow-md">
            <Store className="w-6 h-6 stroke-[2]" />
          </div>
          <h1 className="font-headline-lg text-headline-lg font-bold text-on-surface tracking-tight">
            Stockroom
          </h1>
          <p className="font-body-sm text-on-surface-variant">
            Private inventory management for retail gift & décor
          </p>
        </div>

        {/* Login Card */}
        <Card className="p-6">
          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMessage && (
              <div
                role="alert"
                className="p-3 rounded bg-error-container/50 border border-error/20 flex items-start gap-2.5 text-error text-body-sm"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <Input
              label="Admin Email"
              type="email"
              iconLeft={Mail}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@stockroom.com"
              disabled={isBusy}
              required
              autoFocus={!authConfig?.demoEnabled}
            />

            <Input
              label="Password"
              type="password"
              iconLeft={Lock}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••••"
              disabled={isBusy}
              required
            />

            <div className="pt-2">
              <Button
                type="submit"
                variant="primary"
                isLoading={isLoading}
                disabled={isBusy}
                iconRight={ArrowRight}
                className="w-full"
              >
                Sign In to Dashboard
              </Button>
            </div>
          </form>

          {showDemoButton && (
            <div className="mt-4 pt-4 border-t border-border-default space-y-2">
              <Button
                type="button"
                variant="outline"
                isLoading={isDemoLoading}
                disabled={isBusy}
                iconLeft={Eye}
                onClick={handleTryDemo}
                className="w-full"
              >
                Try Live Demo →
              </Button>
              <p className="text-[11px] text-muted text-center leading-snug">
                {authConfig?.demoEnabled
                  ? 'Explore read-only sample data — no credentials needed.'
                  : 'Opens the isolated read-only Stockroom demo.'}
              </p>
            </div>
          )}
        </Card>

        {/* Footer Note */}
        <div className="text-center">
          <p className="font-label-sm text-muted">
            Single-tenant shop owner access • Session secured via HTTP-only tokens
          </p>
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
