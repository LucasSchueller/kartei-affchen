import type { NotetypeKey } from './types.js';

/**
 * Marker in the CSS of our basic notetypes. The import recognises them by it: their answer side
 * shows two fields (back and extra), which the generic "basic" pattern does not allow.
 */
export const EXPORT_CSS_MARKER = '/* kartei-affchen:basic */';

const CSS = `.card { font-family: arial; font-size: 20px; text-align: center; color: black; background-color: white; }
img { max-width: 100%; height: auto; }
.zusatz { margin-top: 1em; font-size: 0.85em; color: #555; }`;

export interface NotetypeDef {
  /** Fixed id, so a repeated import into Anki reuses the notetype. */
  id: number;
  name: string;
  cloze: boolean;
  stockKind?: number;
  css: string;
  fields: { name: string; tag?: number }[];
  templates: { name: string; qfmt: string; afmt: string }[];
}

const EXTRA = '{{#Zusatz}}<div class="zusatz">{{Zusatz}}</div>{{/Zusatz}}';
const card = (name: string, q: string, a: string) => ({
  name,
  qfmt: `{{${q}}}`,
  afmt: `{{FrontSide}}\n<hr id=answer>\n{{${a}}}\n${EXTRA}`,
});
const basicFields = [{ name: 'Vorderseite' }, { name: 'Rückseite' }, { name: 'Zusatz' }];

// Templates of Anki's built-in image occlusion (needs Anki 23.10 or later to draw the masks).
const IO_HEAD = `{{#Header}}<div>{{Header}}</div>{{/Header}}
<div style="display: none">{{cloze:Occlusion}}</div>
<div id="err"></div>
<div id="image-occlusion-container">
  {{Image}}
  <canvas id="image-occlusion-canvas"></canvas>
</div>
<script>
try {
  anki.imageOcclusion.setup();
} catch (exc) {
  document.getElementById("err").innerHTML = "Error loading image occlusion. Is your Anki version up to date?<br>" + exc;
}
</script>`;

export const NOTETYPE_DEFS: Record<NotetypeKey, NotetypeDef> = {
  basic: {
    id: 1760000000001,
    name: 'Basic (Kartei-Äffchen)',
    cloze: false,
    css: `${EXPORT_CSS_MARKER}\n${CSS}`,
    fields: basicFields,
    templates: [card('Card 1', 'Vorderseite', 'Rückseite')],
  },
  basicReversed: {
    id: 1760000000002,
    name: 'Basic (and reversed card) (Kartei-Äffchen)',
    cloze: false,
    css: `${EXPORT_CSS_MARKER}\n${CSS}`,
    fields: basicFields,
    templates: [
      card('Card 1', 'Vorderseite', 'Rückseite'),
      card('Card 2', 'Rückseite', 'Vorderseite'),
    ],
  },
  cloze: {
    id: 1760000000003,
    name: 'Cloze (Kartei-Äffchen)',
    cloze: true,
    css: `${CSS}\n.cloze { font-weight: bold; color: blue; }`,
    fields: [{ name: 'Text' }, { name: 'Back Extra' }],
    templates: [
      {
        name: 'Cloze',
        qfmt: '{{cloze:Text}}',
        afmt: '{{cloze:Text}}<br>\n{{Back Extra}}',
      },
    ],
  },
  imageOcclusion: {
    id: 1760000000004,
    name: 'Image Occlusion (Kartei-Äffchen)',
    cloze: true,
    stockKind: 6,
    css: `${CSS}\n#image-occlusion-canvas { --inactive-shape-color: #ffeba2; --active-shape-color: #ff8e8e; --inactive-shape-border: 1px #212121; --active-shape-border: 1px #212121; --highlight-shape-color: #ff8e8e00; --highlight-shape-border: 1px #ff8e8e; }`,
    fields: [
      { name: 'Occlusion', tag: 0 },
      { name: 'Image', tag: 1 },
      { name: 'Header', tag: 2 },
      { name: 'Back Extra', tag: 3 },
      { name: 'Comments', tag: 4 },
    ],
    templates: [
      {
        name: 'Image Occlusion',
        qfmt: IO_HEAD,
        afmt: `${IO_HEAD}
<div><button id="toggle">Toggle Masks</button></div>
{{#Back Extra}}<div>{{Back Extra}}</div>{{/Back Extra}}`,
      },
    ],
  },
};
