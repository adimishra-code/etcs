import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
  label?: string;
}

interface State {
  hasError: boolean;
  error:    Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[ErrorBoundary:${this.props.label ?? 'panel'}]`, error, info.componentStack);
  }

  reset = () => this.setState({ hasError: false, error: null });

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="flex flex-col items-center justify-center h-full gap-3 p-6 text-center">
        <div
          className="w-10 h-10 rounded-xl flex items-center justify-center"
          style={{ background: 'rgba(255,23,68,0.1)', border: '1px solid rgba(255,23,68,0.25)' }}
        >
          <AlertTriangle size={18} style={{ color: '#FF1744' }} />
        </div>
        <div>
          <p className="text-sm font-semibold" style={{ color: '#EFF4FF' }}>
            {this.props.label ?? 'Panel'} crashed
          </p>
          <p className="text-xs mt-1" style={{ color: '#4A5670' }}>
            {this.state.error?.message ?? 'An unexpected error occurred'}
          </p>
        </div>
        <button
          onClick={this.reset}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all"
          style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', color: '#8A9BC0' }}
        >
          <RefreshCw size={11} /> Retry
        </button>
      </div>
    );
  }
}
