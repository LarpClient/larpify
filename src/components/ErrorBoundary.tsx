import { Component, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    console.error('[larpify] render error', error);
  }
  render() {
    if (this.state.error) {
      return (
        <div className="flex flex-col items-center gap-3 p-16 text-center">
          <AlertTriangle className="h-10 w-10 text-[var(--fg-subtle)]" />
          <p className="text-[var(--fg-muted)]">{this.state.error.message}</p>
          <button className="chip" onClick={() => this.setState({ error: null })}>↻</button>
        </div>
      );
    }
    return this.props.children;
  }
}
