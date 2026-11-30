import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

interface State {
  failed: boolean;
}

/** Last line of defence so an unexpected render error shows a recovery screen instead of a blank page. */
export class ErrorBoundary extends Component<{ children?: ReactNode }, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Atmosphere hit an unexpected error', error, info.componentStack);
  }

  private resetSavedData = () => {
    try {
      Object.keys(window.localStorage)
        .filter((k) => k.startsWith('atmosphere.'))
        .forEach((k) => window.localStorage.removeItem(k));
    } catch {
      /* storage unavailable */
    }
    window.location.reload();
  };

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="text-2xl font-semibold">Something went wrong</h1>
        <p className="text-sm text-muted">Atmosphere hit an unexpected problem. Reloading usually fixes it; if it keeps happening, reset your saved settings.</p>
        <div className="flex flex-wrap justify-center gap-3">
          <button type="button" className="btn" onClick={() => window.location.reload()}>
            Reload
          </button>
          <button type="button" className="btn" onClick={this.resetSavedData}>
            Reset saved data
          </button>
        </div>
      </div>
    );
  }
}
