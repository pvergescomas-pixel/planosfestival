import { useEffect, useState } from 'preact/hooks';
import { fmtDate, fmtLen, useT } from '../i18n';
import { deleteProject, listProjects, type Project } from '../storage/db';

export function Home({ onNew, onOpen }: { onNew: () => void; onOpen: (id: string) => void }) {
  const { t, lang, setLang } = useT();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [toDelete, setToDelete] = useState<Project | null>(null);

  const refresh = () => listProjects().then(setProjects, () => setProjects([]));
  useEffect(() => void refresh(), []);

  async function confirmDelete() {
    if (!toDelete) return;
    await deleteProject(toDelete.id);
    setToDelete(null);
    refresh();
  }

  return (
    <div class="screen home">
      <header class="bar">
        <h1>{t('appName')}</h1>
        <div class="grow" />
        <div class="seg" role="group" aria-label="Idioma / Idioma">
          <button class={lang === 'ca' ? 'on' : ''} onClick={() => setLang('ca')}>
            CA
          </button>
          <button class={lang === 'es' ? 'on' : ''} onClick={() => setLang('es')}>
            ES
          </button>
        </div>
        <button class="btn primary" onClick={onNew} data-testid="new-plan">
          ＋ {t('newPlan')}
        </button>
      </header>

      <main class="scroll">
        <h2>{t('myPlans')}</h2>
        {projects && projects.length === 0 && <p class="empty">{t('empty')}</p>}
        <div class="cards">
          {projects?.map((p) => (
            <article class="card" key={p.id}>
              <button class="open" onClick={() => onOpen(p.id)} data-testid="project-card">
                {p.thumb ? <img src={p.thumb} alt="" /> : <div class="ph" />}
                <div class="meta">
                  <strong>{p.name}</strong>
                  <span>
                    {fmtLen(p.base.w * p.base.pxSize)} × {fmtLen(p.base.h * p.base.pxSize)} · {fmtDate(p.updatedAt)}
                  </span>
                </div>
              </button>
              <button class="del" onClick={() => setToDelete(p)} aria-label={t('delete')}>
                ⋯
              </button>
            </article>
          ))}
        </div>
      </main>

      {toDelete && (
        <div class="modal" role="dialog" aria-modal="true">
          <div class="sheet">
            <p>{t('deleteAsk', { name: toDelete.name })}</p>
            <div class="row end">
              <button class="btn ghost" onClick={() => setToDelete(null)}>
                {t('cancel')}
              </button>
              <button class="btn danger" onClick={confirmDelete}>
                {t('delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
