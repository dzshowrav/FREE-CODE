import React from "react";
import { AlertTriangle, RefreshCw, ArrowLeft } from "lucide-react";

interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallbackTitle?: string;
  onReset?: () => void;
  onBack?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * DZ Ember ErrorBoundary preventing any uncaught component error from
 * unmounting the entire app into a blank cream screen or locking navigation.
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || String(error || "Unexpected rendering error"),
    };
  }

  componentDidCatch(error: Error) {
    // Keep error local to the fallback card instead of crashing the whole app
    void error;
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: "" });
    this.props.onReset?.();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <div
        role="alert"
        className="w-full min-h-[220px] flex flex-col items-center justify-center p-5 bg-[var(--fc-bg-canvas)] text-[var(--fc-text-primary)]"
      >
        <div className="w-full max-w-md rounded-[var(--fc-radius-lg)] bg-[var(--fc-bg-surface)] border border-[var(--fc-danger)]/35 p-4 space-y-3 shadow-[var(--fc-shadow-md)]">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-[var(--fc-danger)] shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="text-[14px] font-semibold text-[var(--fc-text-primary)]">
                {this.props.fallbackTitle || "Something went wrong in this view"}
              </div>
              <div className="fc-selectable fc-mono text-[11.5px] text-[var(--fc-text-secondary)] break-words">
                {this.state.message}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            {this.props.onBack && (
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, message: "" });
                  this.props.onBack?.();
                }}
                className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[var(--fc-radius-md)] border border-[var(--fc-border)] bg-[var(--fc-bg-surface)] text-[12.5px] font-medium text-[var(--fc-text-primary)]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>
            )}
            <button
              type="button"
              onClick={this.handleReset}
              className="fc-tap-target fc-focus-ring inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[var(--fc-radius-md)] bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)] text-[12.5px] font-semibold"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  }
}
