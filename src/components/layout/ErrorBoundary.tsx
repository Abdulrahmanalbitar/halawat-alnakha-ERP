import { Component, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Button, Card } from '../ui';

/** Keeps the rest of the system working when one page fails. It is remounted for every route, so moving on clears it. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <Card className="mx-auto mt-10 max-w-md text-center">
        <TriangleAlert className="mx-auto h-8 w-8 text-warn" />
        <div className="mt-3 text-base font-semibold">تعذر عرض هذه الشاشة</div>
        <p className="mt-1 text-sm leading-6 text-ink-3">بياناتك محفوظة ولم تتأثر، وباقي الشاشات تعمل.</p>
        <div className="num mt-3 rounded-lg bg-canvas px-3 py-2 text-2xs text-ink-3" dir="ltr">
          {this.state.error.message}
        </div>
        <div className="mt-4 flex justify-center gap-2">
          <Button onClick={() => location.reload()}>تحديث الصفحة</Button>
          <Button variant="primary" onClick={() => (location.hash = '#/')}>
            لوحة التحكم
          </Button>
        </div>
      </Card>
    );
  }
}
