import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';

export function Shell({
  title,
  back,
  actions,
  children,
}: {
  title: string;
  back?: string | (() => void);
  actions?: ReactNode;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  return (
    <div className="app">
      <header className="topbar">
        {back != null && (
          <button
            type="button"
            className="btn btn--ghost"
            aria-label="戻る"
            onClick={() => (typeof back === 'function' ? back() : navigate(back))}
          >
            ‹
          </button>
        )}
        <h1 className="topbar__title">{title}</h1>
        {actions}
      </header>
      <main className="screen">{children}</main>
    </div>
  );
}

export function Notice({
  kind = 'info',
  children,
}: {
  kind?: 'info' | 'warn' | 'error';
  children: ReactNode;
}) {
  return (
    <p className={`notice notice--${kind}`} role={kind === 'error' ? 'alert' : undefined}>
      {children}
    </p>
  );
}
