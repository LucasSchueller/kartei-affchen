import { fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { expect, it } from 'vitest';
import { I18nextProvider } from 'react-i18next';
import { initI18n } from '../i18n';
import { HighlightTool } from './HighlightTool';

function Field({ initial }: { initial: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState(initial);
  return (
    <>
      <textarea ref={ref} value={value} onChange={(e) => setValue(e.target.value)} />
      <HighlightTool textareaRef={ref} value={value} onValue={setValue} />
    </>
  );
}

it('colours the selection, changes the colour and removes it again', async () => {
  const i18n = await initI18n();
  render(
    <I18nextProvider i18n={i18n}>
      <Field initial="Cave Kalium" />
    </I18nextProvider>,
  );
  const area = screen.getByRole<HTMLTextAreaElement>('textbox');
  const pick = (name: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Farbig markieren' }));
    fireEvent.click(screen.getByRole('button', { name }));
  };
  area.setSelectionRange(5, 11);
  pick('Rot');
  expect(area.value).toBe('Cave :rot[Kalium]');
  expect(screen.queryByRole('group')).toBeNull();
  area.setSelectionRange(12, 12);
  pick('Grün');
  expect(area.value).toBe('Cave :gruen[Kalium]');
  area.setSelectionRange(14, 14);
  pick('Markierung entfernen');
  expect(area.value).toBe('Cave Kalium');
});
