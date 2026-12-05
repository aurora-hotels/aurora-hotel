import {
  Children,
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  LoaderCircle,
  X,
  ChevronLeft,
  ChevronRight,
  Type,
} from 'lucide-react';
import { api, errorMessage } from './api';

export function PageTitle({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <header className="page-title">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="muted">{description}</p>}
      </div>
      {children}
    </header>
  );
}
export function Notice({ error, success }: { error?: string | null; success?: string | null }) {
  if (!error && !success) return null;
  return (
    <div className={`notice ${error ? 'error' : 'success'}`} role={error ? 'alert' : 'status'}>
      {error ? <AlertCircle size={19} /> : <CheckCircle2 size={19} />}
      <span>{error || success}</span>
    </div>
  );
}
export function Empty({
  title = 'Nie ma jeszcze wpisów',
  children,
}: {
  title?: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <h2 className="empty-title">{title}</h2>
      <p>{children}</p>
    </div>
  );
}
export function Loading() {
  return (
    <div className="loading" role="status">
      <LoaderCircle className="spin" size={22} /> Wczytywanie…
    </div>
  );
}
export function Field({
  label,
  hint,
  error,
  children,
  className = '',
}: {
  label: string;
  hint?: string;
  /** Komunikat błędu tego pola; czytnik ekranu odczyta go razem z polem. */
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;
  // Atrybuty powiązania dokładamy do pierwszego pola formularza wewnątrz etykiety.
  const control = Children.map(children, (child, index) =>
    index === 0 && isValidElement(child)
      ? cloneElement(child as ReactElement<Record<string, unknown>>, {
          'aria-describedby': describedBy,
          ...(error ? { 'aria-invalid': true } : {}),
        })
      : child,
  );
  return (
    <label className={`field ${className}`}>
      <span>{label}</span>
      {control}
      {error && (
        <span className="field-error" id={errorId}>
          <AlertCircle size={16} aria-hidden="true" /> {error}
        </span>
      )}
      {hint && <small id={hintId}>{hint}</small>}
    </label>
  );
}

// ---------------------------------------------------------------------------
// Ustawienia wyświetlania (projektowanie uniwersalne: elastyczność użytkowania).
// Wybór zapisujemy w przeglądarce; bez wyboru obowiązują ustawienia systemu.
// ---------------------------------------------------------------------------
type DisplayPrefs = { textSize: string; contrast: string; motion: string };
const DISPLAY_KEY = 'aurora-display';
const DISPLAY_DEFAULT: DisplayPrefs = { textSize: 'normal', contrast: 'auto', motion: 'auto' };
function readDisplayPrefs(): DisplayPrefs {
  try {
    return { ...DISPLAY_DEFAULT, ...JSON.parse(localStorage.getItem(DISPLAY_KEY) || '{}') };
  } catch {
    return DISPLAY_DEFAULT;
  }
}
export function applyDisplayPrefs(prefs: DisplayPrefs = readDisplayPrefs()) {
  const root = document.documentElement;
  const media = (query: string) => window.matchMedia?.(query).matches ?? false;
  root.dataset.textSize = prefs.textSize;
  root.dataset.contrast =
    prefs.contrast === 'auto'
      ? media('(prefers-contrast: more)')
        ? 'high'
        : 'standard'
      : prefs.contrast;
  root.dataset.motion =
    prefs.motion === 'auto'
      ? media('(prefers-reduced-motion: reduce)')
        ? 'reduced'
        : 'standard'
      : prefs.motion;
}
const DISPLAY_OPTIONS: { key: keyof DisplayPrefs; legend: string; options: [string, string][] }[] =
  [
    {
      key: 'textSize',
      legend: 'Rozmiar tekstu',
      options: [
        ['normal', 'Standardowy'],
        ['large', 'Większy'],
        ['xlarge', 'Największy'],
      ],
    },
    {
      key: 'contrast',
      legend: 'Kontrast',
      options: [
        ['auto', 'Jak w systemie'],
        ['standard', 'Standardowy'],
        ['high', 'Wysoki'],
      ],
    },
    {
      key: 'motion',
      legend: 'Animacje',
      options: [
        ['auto', 'Jak w systemie'],
        ['standard', 'Włączone'],
        ['reduced', 'Ograniczone'],
      ],
    },
  ];
export function DisplaySettings() {
  const [prefs, setPrefs] = useState(readDisplayPrefs);
  const panelId = useId();
  useEffect(() => {
    applyDisplayPrefs(prefs);
    try {
      localStorage.setItem(DISPLAY_KEY, JSON.stringify(prefs));
    } catch {
      // Przeglądarka bez dostępu do pamięci: ustawienie działa do odświeżenia strony.
    }
  }, [prefs]);
  return (
    <details className="display-settings">
      <summary aria-controls={panelId}>
        <Type size={18} aria-hidden="true" /> Wygląd
      </summary>
      <div className="display-settings-panel" id={panelId}>
        {DISPLAY_OPTIONS.map((group) => (
          <fieldset key={group.key}>
            <legend>{group.legend}</legend>
            {group.options.map(([value, label]) => (
              <label key={value}>
                <input
                  type="radio"
                  name={`display-${group.key}`}
                  value={value}
                  checked={prefs[group.key] === value}
                  onChange={() => setPrefs({ ...prefs, [group.key]: value })}
                />
                {label}
              </label>
            ))}
          </fieldset>
        ))}
      </div>
    </details>
  );
}
export function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="modal"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-heading">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Zamknij okno">
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Submit({
  busy,
  children,
  ...props
}: {
  busy: boolean;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <button type="submit" className="button primary" {...props} disabled={busy || props.disabled}>
      {busy ? (
        <>
          <LoaderCircle size={17} className="spin" /> Zapisywanie…
        </>
      ) : (
        children
      )}
    </button>
  );
}
const labels: Record<string, string> = {
  confirmed: 'Potwierdzona',
  checked_in: 'W trakcie pobytu',
  completed: 'Zakończona',
  cancelled: 'Anulowana',
  unplanned: 'Do zaplanowania',
  pending: 'Oczekuje',
  unknown: 'Do wyjaśnienia',
  rejected: 'Odrzucona',
  cancel_pending: 'Anulowanie w toku',
  not_reported: 'Do potwierdzenia w D',
  reported: 'Potwierdzono w D',
  client: 'Klient',
  receptionist: 'Recepcja',
  admin: 'Administrator',
};
export function Badge({ value }: { value: string }) {
  return <span className={`badge badge-${value}`}>{labels[value] ?? value}</span>;
}
export function Pagination({
  page,
  total,
  pageSize,
  onChange,
}: {
  page: number;
  total: number;
  pageSize: number;
  onChange: (page: number) => void;
}) {
  if (total <= pageSize) return null;
  return (
    <div className="pagination">
      <span>
        {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} z {total}
      </span>
      <button
        className="button secondary"
        onClick={() => onChange(page - 1)}
        disabled={page === 1}
        aria-label="Poprzednia strona"
      >
        <ChevronLeft size={16} />
      </button>
      <button
        className="button secondary"
        onClick={() => onChange(page + 1)}
        disabled={page * pageSize >= total}
        aria-label="Następna strona"
      >
        <ChevronRight size={16} />
      </button>
    </div>
  );
}
export function useResource<T>(path: string, revision = 0) {
  const [data, setData] = useState<T | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    api<T>(path)
      .then((value) => {
        if (current) setData(value);
      })
      .catch((e) => {
        if (current) setError(errorMessage(e));
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [path, revision]);
  return { data, loading, error, setData };
}
export function FormActions({ children }: { children: ReactNode }) {
  return <div className="form-actions">{children}</div>;
}
export type FormSubmit = (event: FormEvent<HTMLFormElement>) => void;
