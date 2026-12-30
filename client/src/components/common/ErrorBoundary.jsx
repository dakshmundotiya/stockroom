import React from 'react';
import { AlertTriangle, RotateCw, Home } from 'lucide-react';

const keysChanged = (prevKeys = [], nextKeys = []) => {
  if (!Array.isArray(prevKeys) || !Array.isArray(nextKeys)) return false;
  if (prevKeys.length !== nextKeys.length) return true;
  return prevKeys.some((key, index) => !Object.is(key, nextKeys[index]));
};

/**
 * Reusable React Error Boundary matching Stockroom's design tokens.
 * - Catches rendering/lifecycle errors inside its subtree and prevents full-app white screens.
 * - Supports explicit Retry (resets state + calls optional onReset) and automatic resetKeys.
 * - Logs full diagnostics only in development; never exposes stack traces in production.
 */
export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
    };
    this.handleRetry = this.handleRetry.bind(this);
    this.handleGoHome = this.handleGoHome.bind(this);
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      error: error || new Error('Unexpected rendering error'),
    };
  }

  componentDidCatch(error, errorInfo) {
    if (import.meta.env.DEV) {
      console.error('[ErrorBoundary] Caught rendering error:', error, errorInfo);
    }
    if (typeof this.props.onError === 'function') {
      this.props.onError(error, errorInfo);
    }
  }

  componentDidUpdate(prevProps) {
    if (this.state.hasError && keysChanged(prevProps.resetKeys, this.props.resetKeys)) {
      this.setState({ hasError: false, error: null });
    }
  }

  handleRetry() {
    this.setState({ hasError: false, error: null });
    if (typeof this.props.onReset === 'function') {
      this.props.onReset();
    }
  }

  handleGoHome() {
    const target = this.props.homeHref || '/overview';
    if (typeof window !== 'undefined') {
      window.location.assign(target);
    }
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (typeof this.props.fallback === 'function') {
      return this.props.fallback({
        error: import.meta.env.DEV ? this.state.error : null,
        reset: this.handleRetry,
      });
    }

    if (this.props.fallback) {
      return this.props.fallback;
    }

    const {
      title = 'Something went wrong',
      description = 'This view encountered an unexpected error. You can retry loading it without losing your session.',
      showHomeAction = true,
      fullScreen = false,
      className = '',
    } = this.props;

    return (
      <div
        role="alert"
        className={`flex items-center justify-center p-6 ${
          fullScreen ? 'min-h-screen bg-surface' : 'min-h-[320px]'
        } ${className}`}
      >
        <div className="w-full max-w-md bg-surface-container-lowest border border-border-default rounded-xl p-6 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-full bg-error-container/60 text-error flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6 stroke-[1.75]" aria-hidden="true" />
          </div>

          <div className="space-y-1.5">
            <h2 className="font-headline-sm text-headline-sm font-semibold text-on-surface">
              {title}
            </h2>
            <p className="font-body-sm text-body-sm text-on-surface-variant leading-relaxed">
              {description}
            </p>
          </div>

          {import.meta.env.DEV && this.state.error?.message && (
            <pre className="text-left text-[11px] font-mono text-error bg-error-container/30 border border-error/20 rounded-lg p-3 overflow-x-auto max-h-32 whitespace-pre-wrap break-words">
              {this.state.error.message}
            </pre>
          )}

          <div className="flex items-center justify-center gap-2.5 pt-1 flex-wrap">
            <button
              type="button"
              onClick={this.handleRetry}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded bg-primary-container text-white text-body-sm font-medium hover:bg-[#1e4632] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-container focus-visible:ring-offset-2 cursor-pointer"
            >
              <RotateCw className="w-4 h-4" aria-hidden="true" />
              <span>Try Again</span>
            </button>

            {showHomeAction && (
              <button
                type="button"
                onClick={this.handleGoHome}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded border border-border-default bg-surface-container-lowest text-on-surface text-body-sm font-medium hover:bg-surface-container-high transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-container focus-visible:ring-offset-2 cursor-pointer"
              >
                <Home className="w-4 h-4" aria-hidden="true" />
                <span>Go to Overview</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
