import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useAction } from './useAction';

it('runs a create only once however often it is submitted', async () => {
  const { result } = renderHook(() => useAction('test'));
  let finish!: () => void;
  const create = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
  let first!: Promise<boolean>;
  let second!: Promise<boolean>;
  act(() => {
    first = result.current.runOnce(create);
    second = result.current.runOnce(create);
  });
  expect(result.current.busy).toBe(true);
  expect(await second).toBe(false);
  await act(async () => {
    finish();
    expect(await first).toBe(true);
  });
  expect(create).toHaveBeenCalledTimes(1);
  expect(result.current.busy).toBe(false);
});
