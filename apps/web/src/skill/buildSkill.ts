import { strToU8, zipSync } from 'fflate';
import guideSource from '../../../../docs/format/stapel-erstellen.md?raw';
import skillSource from './SKILL.md?raw';

/** Folder in the ZIP; Claude requires it to equal `name` in the front matter of SKILL.md. */
export const SKILL_NAME = 'lernpaket-erstellen';
const DOCS_URL = 'https://github.com/LucasSchueller/kartei-affchen/blob/main/docs/format/';
const SCRIPT_BLOCK = /```python\n(#!\/usr\/bin\/env python3\n[\s\S]*?)```/;

export interface SkillFile {
  blob: Blob;
  name: string;
  /** Edition of the guide, for example "1.2". */
  edition: string;
}

/**
 * Files of the Claude skill. The guide in `docs/format/stapel-erstellen.md` is the only source for
 * format and build script; SKILL.md just holds the workflow. Throws if the guide lost a part.
 */
export function skillFiles(guide: string = guideSource): {
  edition: string;
  files: Record<string, string>;
} {
  const edition = /^Fassung (\d+(?:\.\d+)*)/m.exec(guide)?.[1];
  const script = SCRIPT_BLOCK.exec(guide)?.[1];
  if (!edition || !script) throw new Error('deck guide without edition or build script');
  const text = guide
    .replace(SCRIPT_BLOCK, () => 'Das Skript liegt als `lernpaket_bauen.py` neben dieser Datei.')
    // Links to neighbouring documents would point nowhere inside the skill.
    .replace(/\]\((?!https?:|media\/|#)([\w.-]+)\)/g, (_, file: string) => `](${DOCS_URL}${file})`);
  return {
    edition,
    files: { 'SKILL.md': skillSource, 'anleitung.md': text, 'lernpaket_bauen.py': script },
  };
}

/** The ZIP to upload in Claude: one folder at the root with SKILL.md and its files. */
export function buildSkill(): SkillFile {
  const { edition, files } = skillFiles();
  const folder = Object.fromEntries(Object.entries(files).map(([n, text]) => [n, strToU8(text)]));
  const zip = zipSync({ [SKILL_NAME]: folder });
  return {
    blob: new Blob([zip], { type: 'application/zip' }),
    name: `${SKILL_NAME}.zip`,
    edition,
  };
}
