import { act, render, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  beginStudy,
  canOfferUpdate,
  isStudyRunning,
  useReportStudyRunning,
  useStudyRunning,
} from './studyGate';

describe('study gate', () => {
  it('counts sessions and ends them once', () => {
    const a = beginStudy();
    const b = beginStudy();
    expect(isStudyRunning()).toBe(true);
    a();
    a();
    expect(isStudyRunning()).toBe(true);
    b();
    expect(isStudyRunning()).toBe(false);
  });

  it('only offers an update outside a running session', () => {
    expect(canOfferUpdate(true, false)).toBe(true);
    expect(canOfferUpdate(true, true)).toBe(false);
    expect(canOfferUpdate(false, false)).toBe(false);
  });

  it('follows a component that reports a running session', () => {
    const live = renderHook(() => useStudyRunning());
    expect(live.result.current).toBe(false);
    function Reporter({ active }: { active: boolean }) {
      useReportStudyRunning(active);
      return null;
    }
    const view = render(<Reporter active />);
    expect(live.result.current).toBe(true);
    act(() => view.rerender(<Reporter active={false} />));
    expect(live.result.current).toBe(false);
    act(() => view.rerender(<Reporter active />));
    expect(live.result.current).toBe(true);
    view.unmount();
    expect(live.result.current).toBe(false);
  });
});
