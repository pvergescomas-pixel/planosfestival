import { useEffect, useRef, useState } from 'preact/hooks';
import type { PlanElement, Project } from '../storage/db';
import { useT } from '../i18n';
import type { Orient, PaperId } from '../export/layout';
import { fileName, type ExportFormat } from '../export/files';
import { loadBaseImage, renderSheet, sheetToBlob } from '../export/render';

const FINAL_DPI = 200;
const PREVIEW_DPI = 55;

function Seg<T extends string>({
  label,
  value,
  opts,
  onChange,
  id,
}: {
  label: string;
  value: T;
  opts: [T, string][];
  onChange: (v: T) => void;
  id: string;
}) {
  return (
    <div>
      <span class="k">{label}</span>
      <div class="seg light" role="group" aria-label={label}>
        {opts.map(([v, text]) => (
          <button key={v} class={v === value ? 'on' : ''} aria-pressed={v === value} onClick={() => onChange(v)} data-testid={`${id}-${v}`}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Si el navegador deixa compartir fitxers (Android sí): es veu «Comparteix». */
function canShareFiles(): boolean {
  try {
    return typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File([''], 'a.pdf', { type: 'application/pdf' })] });
  } catch {
    return false;
  }
}

export function ExportDialog({ project, elements, onClose }: { project: Project; elements: PlanElement[]; onClose: () => void }) {
  const { t, lang } = useT();
  const [paper, setPaper] = useState<PaperId>('A3');
  const [orient, setOrient] = useState<Orient>('auto');
  const [area, setArea] = useState<'all' | 'fit'>(elements.length ? 'fit' : 'all');
  const [grid, setGrid] = useState(false);
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [preview, setPreview] = useState('');
  const [scale, setScale] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const imgRef = useRef<HTMLImageElement | null>(null);
  const share = useRef(canShareFiles()).current;

  const opts = () => ({ project, elements, paper, orient, area, grid, lang });

  // vista prèvia: mateix procés que el fitxer final, però a baixa resolució
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(async () => {
      try {
        imgRef.current ??= await loadBaseImage(project.id);
        if (!alive) return;
        const sheet = renderSheet({ ...opts(), img: imgRef.current, dpi: PREVIEW_DPI });
        setScale(sheet.layout.scale);
        setPreview(sheet.canvas.toDataURL('image/jpeg', 0.85));
        setErr('');
      } catch (e) {
        if (alive) setErr(t('exError', { msg: (e as Error).message }));
      }
    }, 120);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paper, orient, area, grid, lang]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function make(): Promise<{ blob: Blob; name: string }> {
    imgRef.current ??= await loadBaseImage(project.id);
    await new Promise((r) => setTimeout(r, 30)); // deixa pintar «Creant el fitxer…»
    const sheet = renderSheet({ ...opts(), img: imgRef.current, dpi: FINAL_DPI });
    const blob = await sheetToBlob(sheet, format, project.name);
    return { blob, name: fileName(project.name, paper, format) };
  }

  async function run(action: (f: { blob: Blob; name: string }) => Promise<void>) {
    setBusy(true);
    setErr('');
    try {
      await action(await make());
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setErr(t('exError', { msg: (e as Error).message }));
    } finally {
      setBusy(false);
    }
  }

  const save = () =>
    run(async ({ blob, name }) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });

  const shareFile = () =>
    run(async ({ blob, name }) => {
      await navigator.share({ files: [new File([blob], name, { type: blob.type })], title: project.name });
    });

  return (
    <div class="modal" role="dialog" aria-modal="true" aria-label={t('exportTitle')} data-testid="export" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="exportbox">
        <div class="exhead">
          <h3>{t('exportTitle')}</h3>
          <button class="btn ghost-dark" onClick={onClose} aria-label={t('close')} data-testid="ex-close">
            ✕
          </button>
        </div>
        <div class="exbody">
          <div class="expreview">
            {preview ? <img src={preview} alt="" data-testid="ex-preview" data-scale={scale} /> : <p class="muted">{t('exMaking')}</p>}
          </div>
          <div class="exopts">
            <Seg id="ex-paper" label={t('exPaper')} value={paper} onChange={setPaper} opts={[['A4', 'A4'], ['A3', 'A3']]} />
            <Seg
              id="ex-orient"
              label={t('exOrient')}
              value={orient}
              onChange={setOrient}
              opts={[['auto', t('exAuto')], ['landscape', t('exLandscape')], ['portrait', t('exPortrait')]]}
            />
            {elements.length > 0 && (
              <Seg id="ex-area" label={t('exArea')} value={area} onChange={setArea} opts={[['fit', t('exAreaFit')], ['all', t('exAreaAll')]]} />
            )}
            <Seg id="ex-format" label={t('exFormat')} value={format} onChange={setFormat} opts={[['pdf', 'PDF'], ['png', 'PNG']]} />
            <label class="chk">
              <input type="checkbox" checked={grid} onChange={(e) => setGrid((e.target as HTMLInputElement).checked)} data-testid="ex-grid" /> {t('grid')}
            </label>
            {scale > 0 && (
              <p class="exscale" data-testid="ex-scale">
                {t('exScale', { n: scale })} · {t('exScaleNote', { paper })}
              </p>
            )}
            <p class="muted exhint">{t('exHint')}</p>
            {err && <p class="exerr" role="alert">{err}</p>}
            <button class="btn primary big" onClick={save} disabled={busy || !preview} data-testid="ex-save">
              {busy ? t('exMakingFile') : `⤓ ${t('exSave')}`}
            </button>
            {share && (
              <button class="btn big" onClick={shareFile} disabled={busy || !preview} data-testid="ex-share">
                ↗ {t('exShare')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
