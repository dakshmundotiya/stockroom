import React from 'react';
import { Link } from 'react-router-dom';
import { HelpCircle, ArrowLeft } from 'lucide-react';
import Button from '../components/common/Button';

export const NotFoundPage = () => {
  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-6 space-y-4">
      <div className="w-14 h-14 rounded-full bg-surface-container-high flex items-center justify-center text-muted">
        <HelpCircle className="w-7 h-7 stroke-[1.5]" />
      </div>

      <h1 className="font-headline-lg text-headline-lg font-bold text-on-surface">
        Page Not Found
      </h1>

      <p className="font-body-md text-on-surface-variant max-w-md">
        The inventory screen or route you are attempting to visit does not exist.
      </p>

      <div className="pt-2">
        <Link to="/overview">
          <Button variant="primary" iconLeft={ArrowLeft}>
            Return to Overview
          </Button>
        </Link>
      </div>
    </div>
  );
};

export default NotFoundPage;
