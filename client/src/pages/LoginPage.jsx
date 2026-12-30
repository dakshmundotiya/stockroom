import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Store, Lock, Mail, ArrowRight, AlertCircle } from 'lucide-react';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
import Card from '../components/common/Card';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';

export const LoginPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { addToast } = useToast();
  const { login, isAuthenticated } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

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
    if (isLoading) return;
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
              disabled={isLoading}
              required
              autoFocus
            />

            <Input
              label="Password"
              type="password"
              iconLeft={Lock}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••••"
              disabled={isLoading}
              required
            />

            <div className="pt-2">
              <Button
                type="submit"
                variant="primary"
                isLoading={isLoading}
                iconRight={ArrowRight}
                className="w-full"
              >
                Sign In to Dashboard
              </Button>
            </div>
          </form>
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
