import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RatingButtonView, RatingGroup } from './index.js';

const LABEL = 'Bewertung';
const RECOMMENDED = 'Empfohlen';

function group(recommended: number | undefined, values: readonly number[] = [1, 2, 3, 4]) {
  return renderToStaticMarkup(
    createElement(
      RatingGroup,
      {
        count: values.length,
        label: LABEL,
        ...(recommended === undefined ? {} : { recommended, recommendedDescription: RECOMMENDED }),
      },
      values.map((value) =>
        createElement(RatingButtonView, { key: value, tone: 'good', name: `n${value}`, value }),
      ),
    ),
  );
}

/** Splits the markup of the group into one string per rating button. */
function buttons(html: string): string[] {
  return html.split('<button').slice(1);
}

describe('RatingGroup recommended', () => {
  it('marks nothing when no value is recommended', () => {
    const html = group(undefined);
    expect(html).not.toContain('ka-rate--recommended');
    expect(html).not.toContain('aria-description');
  });

  it('marks only the button with the recommended value', () => {
    const list = buttons(group(3));
    expect(list).toHaveLength(4);
    const [, , third, fourth] = list;
    expect(third).toContain('ka-rate--recommended');
    expect(third).toContain(`aria-description="${RECOMMENDED}"`);
    expect(fourth).not.toContain('ka-rate--recommended');
    expect(fourth).not.toContain('aria-description');
    expect(list.filter((b) => b.includes('ka-rate--recommended'))).toHaveLength(1);
  });

  it('marks nothing when the recommended value matches no button', () => {
    expect(group(9)).not.toContain('ka-rate--recommended');
  });

  it('keeps the group label and count unchanged', () => {
    const html = group(2);
    expect(html).toContain(`aria-label="${LABEL}"`);
    expect(html).toContain('data-count="4"');
  });

  it('leaves a button without a value unmarked in a recommending group', () => {
    const html = renderToStaticMarkup(
      createElement(
        RatingGroup,
        { count: 1, label: LABEL, recommended: 1, recommendedDescription: RECOMMENDED },
        createElement(RatingButtonView, { tone: 'good', name: 'n' }),
      ),
    );
    expect(html).not.toContain('ka-rate--recommended');
  });
});
