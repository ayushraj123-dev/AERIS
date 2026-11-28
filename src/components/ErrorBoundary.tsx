import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button, Surface } from '@/components/ui/primitives';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected rendering error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#EDF2F8] flex items-center justify-center px-4">
          <Surface variant="elevated" className="max-w-md w-full p-7 text-center space-y-4">
            <AlertTriangle className="h-10 w-10 text-[#D97706] mx-auto" />
            <h1 className="font-[var(--font-display)] text-2xl font-bold text-[#0E1726]">
              AERIS Encountered an Issue
            </h1>
            <p className="text-xs sm:text-sm text-[#334155] leading-relaxed">
              {this.state.message}
            </p>
            <Button type="button" onClick={() => window.location.reload()}>
              <RefreshCw className="h-4 w-4" />
              Reload Application
            </Button>
          </Surface>
        </div>
      );
    }
    return this.props.children;
  }
}
