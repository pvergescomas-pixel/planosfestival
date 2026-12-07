import type { PaperId } from './layout';

export type ExportFormat = 'pdf' | 'png';

/** Nom de fitxer segur: només lletres, xifres i guions (el títol l'escriu l'usuari). */
export function fileName(title: string, paper: PaperId, format: ExportFormat): string {
  const slug = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${slug || 'plano'}-${paper}.${format}`;
}
