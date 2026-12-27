import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { strFromU8, unzipSync } from 'fflate';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import type { ShareEnv } from '../data/backup';
import { initI18n } from '../i18n';
import { buildSkill, SKILL_NAME, skillFiles } from './buildSkill';
import { ClaudeSkillCard } from './ClaudeSkillCard';

/** jsdom blobs have no `arrayBuffer()`. */
function bytesOf(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(new Error('read failed'));
    reader.readAsArrayBuffer(blob);
  });
}

describe('Claude skill', () => {
  it('meets the upload rules of Claude: one folder named like the skill, valid front matter', async () => {
    const { blob } = buildSkill();
    const files = unzipSync(await bytesOf(blob));
    const names = Object.keys(files).filter((n) => !n.endsWith('/'));
    expect(names.sort()).toEqual(
      ['SKILL.md', 'anleitung.md', 'lernpaket_bauen.py'].map((n) => `${SKILL_NAME}/${n}`),
    );
    const skill = strFromU8(files[`${SKILL_NAME}/SKILL.md`] ?? new Uint8Array());
    const front = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(skill);
    expect(front?.[1]).toBe(SKILL_NAME);
    expect(front?.[2]?.length).toBeLessThanOrEqual(1024);
    expect(front?.[2]).not.toMatch(/[<>]/);
  });

  it('takes guide and script from the docs and leaves no dead links', () => {
    const { files, edition } = skillFiles();
    const guide = files['anleitung.md'] ?? '';
    expect(guide).toContain(`Fassung ${edition}`);
    expect(guide).not.toContain('#!/usr/bin/env python3');
    expect(guide).toContain('## 12. Gute Karten schreiben');
    expect(files['lernpaket_bauen.py']).toMatch(/^#!\/usr\/bin\/env python3\n[\s\S]*main\(\)\n$/);
    const targets = [...guide.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1] ?? '');
    expect(targets.filter((x) => !/^(https:\/\/|media\/)/.test(x))).toEqual([]);
  });

  it('refuses to build from a guide without the script', () => {
    expect(() => skillFiles('Fassung 9.9\n')).toThrow();
  });

  async function tapDownload(shareEnv: ShareEnv) {
    const i18n = await initI18n();
    render(
      <I18nextProvider i18n={i18n}>
        <ClaudeSkillCard shareEnv={shareEnv} />
      </I18nextProvider>,
    );
    await userEvent.click(screen.getByTestId('skill-download'));
  }

  it('hands over the ZIP and names its edition', async () => {
    const download = vi.fn();
    await tapDownload({ prefersShare: false, download });
    expect(await screen.findByTestId('skill-done')).toHaveTextContent(skillFiles().edition);
    expect(download).toHaveBeenCalledWith(expect.any(Blob), 'lernpaket-erstellen.zip');
  });

  it('downloads when a touch browser refuses to share a ZIP', async () => {
    const download = vi.fn();
    const share = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
    await tapDownload({ prefersShare: true, canShare: () => true, share, download });
    expect(await screen.findByTestId('skill-done')).toBeInTheDocument();
    expect(download).toHaveBeenCalledOnce();
  });

  it('claims nothing after the share sheet was closed', async () => {
    const download = vi.fn();
    const share = vi.fn(() => Promise.reject(new DOMException('closed', 'AbortError')));
    await tapDownload({ prefersShare: true, canShare: () => true, share, download });
    await waitFor(() => expect(screen.getByTestId('skill-download')).toBeEnabled());
    expect(share).toHaveBeenCalledOnce();
    expect(screen.queryByTestId('skill-done')).not.toBeInTheDocument();
    expect(download).not.toHaveBeenCalled();
  });
});
