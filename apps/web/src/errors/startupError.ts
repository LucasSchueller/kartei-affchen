import de from '../i18n/de.json';

/**
 * Last resort when React or the translations did not start: plain DOM without either, so the
 * user never faces a white page.
 */
export function showStartupError(container: HTMLElement): void {
  const box = document.createElement('div');
  box.setAttribute('role', 'alert');
  box.className = 'mx-auto flex max-w-[640px] flex-col gap-3 p-6';
  const title = document.createElement('h1');
  title.textContent = de.appError.startTitle;
  const body = document.createElement('p');
  body.textContent = de.appError.startBody;
  const reload = document.createElement('button');
  reload.type = 'button';
  reload.className = 'ka-btn ka-btn--primary self-start';
  reload.textContent = de.update.reload;
  reload.addEventListener('click', () => window.location.reload());
  box.append(title, body, reload);
  container.replaceChildren(box);
}
