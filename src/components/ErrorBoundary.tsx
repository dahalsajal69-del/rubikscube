import React, { Component, ErrorInfo, ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error in component tree:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="w-full h-screen bg-zinc-950 text-zinc-100 flex flex-col items-center justify-center p-6 text-center select-none">
          <div className="p-4 bg-indigo-500/10 border border-indigo-500/30 rounded-2xl mb-4 max-w-md w-full">
            <h2 className="text-xl font-bold text-white mb-2">Notice</h2>
            <p className="text-xs text-zinc-400 mb-4">
              A temporary rendering issue occurred. Click below to reset the view.
            </p>
            <button
              onClick={() => {
                this.setState({ hasError: false, error: null });
                window.location.reload();
              }}
              className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition-all active:scale-95 shadow-lg"
            >
              Reload Rubik's Cube
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
