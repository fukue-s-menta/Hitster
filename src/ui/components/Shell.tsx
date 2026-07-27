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

/**
 * 画面下部に貼りつく操作バー。
 *
 * ゲームを進める操作は手番のどの段階でも「画面のいちばん下」に出る。本文の
 * 流れに従わせると、段階ごとに本文の高さが違うぶんボタンの位置も動き、毎回
 * 探すことになるため。各画面はここに主要な操作を1つだけ置く。
 */
export function ActionBar({
  className = '',
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return <div className={`actionbar ${className}`.trim()}>{children}</div>;
}

/** 操作バーに入れる主要ボタン。押す場所を一定にするため見た目も揃える。 */
export function PrimaryAction({
  label,
  onClick,
  disabled = false,
  tone = 'primary',
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: 'primary' | 'plain';
}) {
  return (
    <button
      type="button"
      className={`btn btn--block btn--lg${tone === 'primary' ? ' btn--primary' : ''}`}
      disabled={disabled}
      onClick={onClick}
    >
      {label}
    </button>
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
