import { useMemo } from 'react';
import type { RenderOptions } from '@kartei/content';
import type { Source } from '@kartei/core';
import { useLive } from '../store/useLive';
import { sourceTooltip } from './evidence';
import { webUrl } from './webUrl';

type ResolveSource = NonNullable<RenderOptions['resolveSource']>;

/**
 * `RenderOptions.resolveSource` over the live source list: `[NS 529]` becomes a citation for
 * a known short name, an unknown one stays literal. Stable until the list changes.
 */
export function useResolveSource(): ResolveSource {
  const sources = useLive((s) => s.sources.list(), []);
  const list = sources.status === 'ready' ? sources.value : undefined;
  return useMemo(() => {
    const byShort = new Map<string, Source>();
    for (const s of list ?? []) if (!byShort.has(s.short)) byShort.set(s.short, s);
    return (short: string) => {
      const found = byShort.get(short);
      if (!found) return undefined;
      const title = sourceTooltip(found);
      const url = webUrl(found.url);
      return {
        label: found.short,
        ...(title ? { title } : {}),
        ...(url !== undefined ? { url } : {}),
      };
    };
  }, [list]);
}
