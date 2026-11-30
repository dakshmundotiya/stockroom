import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Store, Lock, Mail, ArrowRight } from 'lucide-react';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
import Card from '../components/common/Card';
import { useToast } from '../context/ToastContext';

export const LoginPage = () => {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const [email, setEmail] = useState('owner@stockroom.com');
  const [password, setPassword] = useState('••••••••••••');
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = (e) => {
    e.preventDefault();
    setIsLoading(true);

    setTimeout(() => {
      setIsLoading(false);
      addToast({
        type: 'success',
        title: 'Authentication Successful',
        message: 'Welcome back, Rajesh!',
      });
      navigate('/overview');
    }, 600);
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
            <Input
              label="Admin Email"
              type="email"
              iconLeft={Mail}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@stockroom.com"
              required
            />

            <Input
              label="Password"
              type="password"
              iconLeft={Lock}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••••"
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
