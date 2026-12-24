import React from 'react';
import { css } from '@linaria/core';

import { t, useLocale } from '@/i18n';

type ErrorBoundaryProps = {
  children: React.ReactNode;
  fallback?: React.ReactNode;
};

type ErrorBoundaryState = {
  hasError: boolean;
  error: Error | null;
};

const fallbackStyles = css`
  padding: 2rem;
  text-align: center;
`;

const fallbackMessageStyles = css`
  color: var(--haze-color-text-muted);
  margin-top: 0.5rem;
`;

const fallbackButtonStyles = css`
  margin-top: 1rem;
  padding: 0.5rem 1rem;
  cursor: pointer;
  border-radius: 4px;
  border: 1px solid var(--haze-color-border);
  background: var(--haze-color-bg-muted);
  color: var(--haze-color-text);
`;

function ErrorBoundaryFallback({ error, onRetry }: { error: Error | null; onRetry: () => void }) {
  useLocale();
  return (
    <div className={fallbackStyles}>
      <h2>{t('common.somethingWentWrong')}</h2>
      <p className={fallbackMessageStyles}>{error?.message ?? t('common.unexpectedError')}</p>
      <button onClick={onRetry} className={fallbackButtonStyles}>
        {t('common.tryAgain')}
      </button>
    </div>
  );
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('ErrorBoundary caught:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <ErrorBoundaryFallback
          error={this.state.error}
          onRetry={() => this.setState({ hasError: false, error: null })}
        />
      );
    }

    return this.props.children;
  }
}
