import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Download, Eye, RotateCcw, Upload } from 'lucide-react';
import { api, errorMessage, patch, post } from '../api';
import { Field, FormActions, Loading, Notice, PageTitle, Submit, useResource } from '../components';
import type { IntegrationDetails, IntegrationProfile, Partner } from '../types';

// Konfiguracja połączenia z API grupy, która ma własne adresy, nazwy pól i sposób logowania.
// Opis pól i przykłady: docs/api/konfiguracja-integracji.md.

const partnerNames: Record<Partner, string> = { A: 'Masaże', B: 'Treningi', D: 'Vouchery' };
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
const AUTH_TYPES: [string, string, string][] = [
  ['header', 'Klucz w nagłówku', 'Na przykład X-API-Key: <klucz>.'],
  ['bearer', 'Bearer w nagłówku Authorization', 'Authorization: Bearer <klucz>.'],
  ['basic', 'Basic (użytkownik i hasło)', 'Hasłem jest zapisany klucz partnera.'],
  [
    'query',
    'Parametr w adresie',
    'Np. ?token=<klucz>. Mniej bezpieczne: adres trafia do dzienników.',
  ],
  ['none', 'Bez logowania', 'Tylko dla otwartych środowisk testowych.'],
];
type Draft = {
  authType: string;
  authName: string;
  authUsername: string;
  headers: string;
  idempotencyHeader: string;
  retries: string;
  retryDelayMs: string;
  endpoints: Record<string, { method: string; path: string }>;
  responseEnvelope: string;
  statusMap: string;
  fields: string;
};
const lines = (value: Record<string, string> | undefined, separator: string) =>
  Object.entries(value ?? {})
    .map(([k, v]) => `${k}${separator}${v}`)
    .join('\n');
function draftFrom(details: IntegrationDetails): Draft {
  const saved = details.profile;
  const effective = details.effectiveProfile;
  const fields = {
    ...(saved.requestFields ? { requestFields: saved.requestFields } : {}),
    ...(saved.requestExtras ? { requestExtras: saved.requestExtras } : {}),
    ...(saved.responseFields ? { responseFields: saved.responseFields } : {}),
  };
  return {
    authType: effective.auth.type,
    authName: effective.auth.name,
    authUsername: effective.auth.username,
    headers: lines(saved.headers, ': '),
    idempotencyHeader: saved.idempotencyHeader ?? '',
    retries: String(effective.retries),
    retryDelayMs: String(effective.retryDelayMs),
    endpoints: Object.fromEntries(
      details.operations.map((op) => [
        op.id,
        {
          method: saved.endpoints?.[op.id]?.method ?? '',
          path: saved.endpoints?.[op.id]?.path ?? '',
        },
      ]),
    ),
    responseEnvelope: saved.responseEnvelope ?? '',
    statusMap: lines(saved.statusMap, ' = '),
    fields: Object.keys(fields).length ? JSON.stringify(fields, null, 2) : '',
  };
}
function parsePairs(text: string, separator: RegExp, label: string) {
  const out: Record<string, string> = {};
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .forEach((line, index) => {
      const match = line.match(separator);
      if (!match) throw new Error(`${label}, wiersz ${index + 1}: brakuje separatora.`);
      out[match[1]!.trim()] = match[2]!.trim();
    });
  return out;
}
/** Buduje profil z formularza; pomija wartości domyślne, żeby plik był krótki. */
function profileFrom(draft: Draft, details: IntegrationDetails) {
  const errors: Record<string, string> = {};
  const profile: IntegrationProfile = {};
  profile.auth = {
    type: draft.authType as NonNullable<IntegrationProfile['auth']>['type'],
    ...(['header', 'bearer', 'query'].includes(draft.authType) && draft.authName
      ? { name: draft.authName }
      : {}),
    ...(draft.authType === 'basic' ? { username: draft.authUsername } : {}),
  };
  try {
    const headers = parsePairs(draft.headers, /^([^:]+):(.*)$/, 'Nagłówki');
    if (Object.keys(headers).length) profile.headers = headers;
  } catch (e) {
    errors.headers = (e as Error).message;
  }
  if (draft.idempotencyHeader) profile.idempotencyHeader = draft.idempotencyHeader;
  profile.retries = Number(draft.retries);
  profile.retryDelayMs = Number(draft.retryDelayMs);
  const endpoints: NonNullable<IntegrationProfile['endpoints']> = {};
  for (const op of details.operations) {
    const own = draft.endpoints[op.id];
    if (own?.method || own?.path)
      endpoints[op.id] = {
        ...(own.method ? { method: own.method as (typeof METHODS)[number] } : {}),
        ...(own.path ? { path: own.path } : {}),
      };
  }
  if (Object.keys(endpoints).length) profile.endpoints = endpoints;
  if (draft.responseEnvelope) profile.responseEnvelope = draft.responseEnvelope;
  try {
    const statusMap = parsePairs(draft.statusMap, /^([^=]+)=(.*)$/, 'Stany');
    if (Object.keys(statusMap).length)
      profile.statusMap = statusMap as IntegrationProfile['statusMap'];
  } catch (e) {
    errors.statusMap = (e as Error).message;
  }
  if (draft.fields.trim())
    try {
      Object.assign(profile, JSON.parse(draft.fields));
    } catch {
      errors.fields = 'To nie jest poprawny JSON. Sprawdź nawiasy, cudzysłowy i przecinki.';
    }
  return { profile, errors };
}

export default function AdminIntegrationApiPage() {
  const partner = (useParams().partner ?? 'A').toUpperCase() as Partner;
  const [revision, setRevision] = useState(0);
  const details = useResource<IntegrationDetails>(`/admin/integrations/${partner}`, revision);
  const [draft, setDraft] = useState<Draft | null>(null),
    [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [fieldErrors, setFieldErrors] = useState<Record<string, string>>({}),
    [previewOp, setPreviewOp] = useState('health'),
    [sample, setSample] = useState(''),
    [preview, setPreview] = useState<unknown>(null);
  useEffect(() => {
    if (details.data) setDraft(draftFrom(details.data));
  }, [details.data]);
  if (details.loading && !details.data) return <Loading />;
  if (!details.data || !draft)
    return <Notice error={details.error || 'Nie znaleziono partnera.'} />;
  const info = details.data;
  const set = (changes: Partial<Draft>) => setDraft({ ...draft, ...changes });
  const authHelp = AUTH_TYPES.find(([value]) => value === draft.authType)?.[2];

  function collect() {
    const result = profileFrom(draft!, info);
    setFieldErrors(result.errors);
    if (Object.keys(result.errors).length) {
      setError('Popraw zaznaczone pola. Nic nie zostało zapisane.');
      return null;
    }
    return result.profile;
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSuccess('');
    const profile = collect();
    if (!profile) return;
    setBusy('save');
    try {
      await patch(`/admin/integrations/${partner}`, { profile });
      setSuccess(
        'Zapisano konfigurację API. Sprawdź połączenie przyciskiem „Testuj” na liście integracji.',
      );
      setRevision((v) => v + 1);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy('');
    }
  }
  async function reset() {
    if (
      !window.confirm(
        'Przywrócić domyślny kontrakt? Własne adresy i mapowanie pól zostaną usunięte.',
      )
    )
      return;
    setBusy('reset');
    setError('');
    try {
      await patch(`/admin/integrations/${partner}`, { profile: null });
      setSuccess('Przywrócono domyślny kontrakt z dokumentacji API.');
      setRevision((v) => v + 1);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy('');
    }
  }
  async function exportFile() {
    setError('');
    try {
      const data = await api<unknown>(`/admin/integrations/${partner}/profile`);
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = `aurora-integracja-${partner}.json`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    setSuccess('');
    try {
      const data = JSON.parse(await file.text());
      if (data.format !== 'aurora-integration-profile/1')
        throw new Error('To nie jest plik z eksportu konfiguracji integracji Aurora.');
      if (data.partner !== partner)
        throw new Error(`Plik dotyczy partnera ${data.partner}, a edytujesz partnera ${partner}.`);
      const { format: _format, partner: _partner, ...settings } = data;
      setBusy('import');
      await patch(`/admin/integrations/${partner}`, settings);
      setSuccess(`Wczytano konfigurację z pliku ${file.name}. Klucz partnera pozostał bez zmian.`);
      setRevision((v) => v + 1);
    } catch (e) {
      setError(e instanceof SyntaxError ? 'Plik nie zawiera poprawnego JSON.' : errorMessage(e));
    } finally {
      setBusy('');
    }
  }
  async function showPreview() {
    setError('');
    setPreview(null);
    const profile = collect();
    if (!profile) return;
    let response: unknown;
    if (sample.trim())
      try {
        response = JSON.parse(sample);
      } catch {
        setFieldErrors({
          ...fieldErrors,
          sample: 'Przykładowa odpowiedź nie jest poprawnym JSON.',
        });
        return;
      }
    setBusy('preview');
    try {
      setPreview(
        await post(`/admin/integrations/${partner}/preview`, {
          operation: previewOp,
          profile,
          ...(response !== undefined ? { response } : {}),
        }),
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy('');
    }
  }
  const result = preview as {
    request: { method: string; url: string; headers: Record<string, string>; body: unknown };
    response?: { valid: boolean; problems: string[]; mapped: unknown };
  } | null;

  return (
    <>
      <PageTitle
        eyebrow={`Partner ${partner}: ${partnerNames[partner]}`}
        title="Konfiguracja API partnera"
        description="Dopasuj adresy, logowanie i nazwy pól do API drugiej grupy. Puste pola oznaczają domyślny kontrakt z dokumentacji."
      >
        <Link className="button secondary" to="/admin/integrations">
          <ArrowLeft size={16} aria-hidden="true" /> Wróć do integracji
        </Link>
      </PageTitle>
      <Notice error={error} />
      <Notice success={success} />
      <form className="stack" onSubmit={save} noValidate>
        <section className="panel stack" aria-labelledby="api-auth">
          <h2 id="api-auth">Logowanie do API partnera</h2>
          <p className="muted">
            Klucz partnera zapisujesz w oknie „Ustawienia” na liście integracji. Tutaj wybierasz,
            jak go wysłać.
          </p>
          <div className="form-grid">
            <Field label="Sposób logowania" hint={authHelp}>
              <select value={draft.authType} onChange={(e) => set({ authType: e.target.value })}>
                {AUTH_TYPES.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            {['header', 'bearer', 'query'].includes(draft.authType) && (
              <Field
                label={draft.authType === 'query' ? 'Nazwa parametru' : 'Nazwa nagłówka'}
                hint={draft.authType === 'query' ? 'Np. token albo api_key.' : 'Np. X-API-Key.'}
              >
                <input
                  value={draft.authName}
                  maxLength={100}
                  onChange={(e) => set({ authName: e.target.value })}
                />
              </Field>
            )}
            {draft.authType === 'basic' && (
              <Field label="Nazwa użytkownika">
                <input
                  value={draft.authUsername}
                  maxLength={200}
                  autoComplete="off"
                  onChange={(e) => set({ authUsername: e.target.value })}
                />
              </Field>
            )}
          </div>
        </section>

        <section className="panel stack" aria-labelledby="api-headers">
          <h2 id="api-headers">Nagłówki i ponowienia</h2>
          <Field
            label="Dodatkowe nagłówki"
            hint="Jeden w wierszu: Nazwa: wartość, np. X-Group: C."
            error={fieldErrors.headers}
          >
            <textarea
              rows={3}
              value={draft.headers}
              spellCheck={false}
              onChange={(e) => set({ headers: e.target.value })}
            />
          </Field>
          <div className="form-grid">
            <Field
              label="Nagłówek z ID operacji przy zapisie"
              hint="Np. Idempotency-Key. Zostaw puste, jeśli partner go nie obsługuje."
            >
              <input
                value={draft.idempotencyHeader}
                maxLength={100}
                onChange={(e) => set({ idempotencyHeader: e.target.value })}
              />
            </Field>
            <Field
              label="Ponowienia odczytu"
              hint="0–3. Zapisów nigdy nie ponawiamy automatycznie."
            >
              <input
                type="number"
                min={0}
                max={3}
                value={draft.retries}
                onChange={(e) => set({ retries: e.target.value })}
              />
            </Field>
            <Field label="Przerwa przed ponowieniem (ms)" hint="0–5000.">
              <input
                type="number"
                min={0}
                max={5000}
                step={100}
                value={draft.retryDelayMs}
                onChange={(e) => set({ retryDelayMs: e.target.value })}
              />
            </Field>
          </div>
        </section>

        <section className="panel stack" aria-labelledby="api-endpoints">
          <h2 id="api-endpoints">Adresy operacji</h2>
          <p className="muted">
            Ścieżki dopisujemy do adresu bazowego <code>{info.baseUrl || '(nie ustawiono)'}</code>.
            Zmienne w nawiasach klamrowych serwer uzupełni sam.
          </p>
          <div className="table-scroll">
            <table>
              <caption className="sr-only">Metoda i ścieżka każdej operacji partnera</caption>
              <thead>
                <tr>
                  <th scope="col">Operacja</th>
                  <th scope="col">Metoda</th>
                  <th scope="col">Ścieżka</th>
                </tr>
              </thead>
              <tbody>
                {info.operations.map((op) => (
                  <tr key={op.id}>
                    <th scope="row">
                      {op.label}
                      <small>
                        <code>{op.id}</code>
                        {op.write ? ' · zapis' : ' · odczyt'}
                        {op.variables.length > 0 &&
                          ` · zmienne: ${op.variables.map((v) => `{${v}}`).join(' ')}`}
                      </small>
                    </th>
                    <td>
                      <select
                        aria-label={`Metoda: ${op.label}`}
                        value={draft.endpoints[op.id]?.method ?? ''}
                        onChange={(e) =>
                          set({
                            endpoints: {
                              ...draft.endpoints,
                              [op.id]: { ...draft.endpoints[op.id]!, method: e.target.value },
                            },
                          })
                        }
                      >
                        <option value="">Domyślna ({op.method})</option>
                        {METHODS.map((m) => (
                          <option key={m}>{m}</option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input
                        aria-label={`Ścieżka: ${op.label}`}
                        value={draft.endpoints[op.id]?.path ?? ''}
                        placeholder={op.path}
                        maxLength={500}
                        spellCheck={false}
                        onChange={(e) =>
                          set({
                            endpoints: {
                              ...draft.endpoints,
                              [op.id]: { ...draft.endpoints[op.id]!, path: e.target.value },
                            },
                          })
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel stack" aria-labelledby="api-fields">
          <h2 id="api-fields">Odpowiedzi i nazwy pól</h2>
          <div className="form-grid">
            <Field
              label="Koperta odpowiedzi"
              hint="Gdzie w odpowiedzi są dane, np. data albo result.payload. Puste: cała odpowiedź."
            >
              <input
                value={draft.responseEnvelope}
                maxLength={200}
                spellCheck={false}
                onChange={(e) => set({ responseEnvelope: e.target.value })}
              />
            </Field>
            <Field
              label="Stany usług partnera"
              hint="Jeden w wierszu: STAN_PARTNERA = confirmed, completed, cancelled albo rejected."
              error={fieldErrors.statusMap}
            >
              <textarea
                rows={4}
                value={draft.statusMap}
                spellCheck={false}
                onChange={(e) => set({ statusMap: e.target.value })}
              />
            </Field>
          </div>
          <Field
            label="Mapowanie pól (JSON, opcjonalnie)"
            hint='Klucze: requestFields, requestExtras, responseFields. Przykład: {"responseFields":{"createBooking":{"id":"ref","status":"state"}}}. Opis w docs/api/konfiguracja-integracji.md.'
            error={fieldErrors.fields}
          >
            <textarea
              rows={10}
              className="code-input"
              value={draft.fields}
              spellCheck={false}
              onChange={(e) => set({ fields: e.target.value })}
            />
          </Field>
        </section>

        <FormActions>
          <button type="button" className="button secondary" onClick={reset} disabled={!!busy}>
            <RotateCcw size={16} aria-hidden="true" /> Przywróć domyślny kontrakt
          </button>
          <Submit busy={busy === 'save'}>Zapisz konfigurację API</Submit>
        </FormActions>
      </form>

      <section className="panel stack" aria-labelledby="api-preview">
        <h2 id="api-preview">Sprawdź przed zapisaniem</h2>
        <p className="muted">
          Podgląd niczego nie wysyła do partnera. Pokazuje żądanie zbudowane z formularza powyżej
          (klucz jest ukryty), a po wklejeniu przykładowej odpowiedzi partnera: jak hotel ją odczyta
          i czego w niej brakuje.
        </p>
        <div className="form-grid">
          <Field label="Operacja">
            <select value={previewOp} onChange={(e) => setPreviewOp(e.target.value)}>
              {info.operations.map((op) => (
                <option key={op.id} value={op.id}>
                  {op.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field
          label="Przykładowa odpowiedź partnera (JSON, opcjonalnie)"
          error={fieldErrors.sample}
        >
          <textarea
            rows={6}
            className="code-input"
            value={sample}
            spellCheck={false}
            onChange={(e) => setSample(e.target.value)}
          />
        </Field>
        <FormActions>
          <button type="button" className="button primary" onClick={showPreview} disabled={!!busy}>
            <Eye size={16} aria-hidden="true" /> Pokaż żądanie i odczyt odpowiedzi
          </button>
        </FormActions>
        {result && (
          <div className="stack" aria-live="polite">
            <h3>Żądanie do partnera</h3>
            <pre className="code-block">
              {`${result.request.method} ${result.request.url}\n${Object.entries(
                result.request.headers,
              )
                .map(([k, v]) => `${k}: ${v}`)
                .join('\n')}${
                result.request.body ? `\n\n${JSON.stringify(result.request.body, null, 2)}` : ''
              }`}
            </pre>
            {result.response && (
              <>
                <h3>Odczyt odpowiedzi</h3>
                <Notice
                  success={result.response.valid ? 'Odpowiedź pasuje do kontraktu hotelu.' : null}
                  error={
                    result.response.valid
                      ? null
                      : `Odpowiedź nie pasuje: ${result.response.problems.join('; ')}`
                  }
                />
                <pre className="code-block">{JSON.stringify(result.response.mapped, null, 2)}</pre>
              </>
            )}
          </div>
        )}
      </section>

      <section className="panel stack" aria-labelledby="api-file">
        <h2 id="api-file">Plik konfiguracji</h2>
        <p className="muted">
          Eksport zapisuje adres, tryb i konfigurację API bez klucza partnera. Ten sam plik możesz
          wczytać na innym serwerze albo przekazać grupie, z którą się łączysz.
        </p>
        <div className="row-actions">
          <button type="button" className="button secondary" onClick={exportFile}>
            <Download size={16} aria-hidden="true" /> Eksportuj do pliku JSON
          </button>
          <label className="button secondary file-button">
            <Upload size={16} aria-hidden="true" /> Wczytaj plik JSON
            <input
              type="file"
              accept="application/json,.json"
              className="sr-only"
              onChange={importFile}
              disabled={!!busy}
            />
          </label>
        </div>
      </section>
    </>
  );
}
