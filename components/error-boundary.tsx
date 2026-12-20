'use client';

import React, { Component, ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { logger } from '@/lib/logger';

interface Props {
  children: ReactNode;
  fallbackLabel?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    logger.error('ErrorBoundary', error.message, { stack: error.stack, componentStack: info.componentStack });
  }

  reset = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center p-8 m-6 rounded-xl bg-destructive-soft text-center gap-4 animate-fade-in" role="alert">
          <div className="w-10 h-10 rounded-lg bg-background flex items-center justify-center">
            <AlertTriangle className="w-5 h-5 text-destructive" />
          </div>
          <div>
            <p className="text-base font-semibold text-destructive">
              {this.props.fallbackLabel ?? 'Something went wrong'}
            </p>
            <p className="text-sm text-muted-foreground mt-1 max-w-xs">
              {this.state.error?.message ?? 'An unexpected error occurred.'}
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={this.reset}
            className="h-10 text-sm gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />Try again
          </Button>
        </div>
      );
    }

    return this.props.children;
  }
}
