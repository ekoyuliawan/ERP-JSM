// The mechanical half of the UI boundaries in coding-standards.md §3, as an inline ESLint
// plugin with a rule id each, so eslint-suppressions.json can hold the violations that were
// there before a rule without hiding a new one of another kind in the same file.

const letter = /\p{L}/u;

const attribute = (element, name) =>
  element.attributes.find((a) => a.type === 'JSXAttribute' && a.name.name === name);

function rule(message, visitor) {
  return {
    meta: { type: 'problem', schema: [], messages: { refused: message } },
    create: (context) =>
      visitor((node) => {
        context.report({ node, messageId: 'refused' });
      }),
  };
}

// Without `scroll` a table wider than its card pushes past it and scrolls the whole page
// sideways, header and menu with it.
const tableScroll = rule(
  'Beri <Table> prop `scroll`, misalnya scroll={{ x: "max-content" }}, agar tabel lebar bergulir di dalam kartunya (coding-standards.md §3).',
  (report) => ({
    "JSXOpeningElement[name.name='Table']"(node) {
      if (attribute(node, 'scroll') === undefined) {
        report(node);
      }
    },
  }),
);

const spacing = /^(margin|padding)|^(gap|rowGap|columnGap|fontSize|lineHeight|borderRadius)$/;
const color = /color$|^(background|fill|stroke)$/i;
const neutralColors = new Set(['inherit', 'transparent', 'currentColor', 'none']);

function isRawSpacing(value) {
  return typeof value === 'number' ? value !== 0 : /\d(px|rem|em)\b/.test(String(value));
}

const tokenValues = rule(
  'Ambil jarak, ukuran huruf, dan warna dari token Ant Design (theme.useToken()), bukan nilai tetap (coding-standards.md §3).',
  (report) => ({
    "JSXAttribute[name.name='style'] Property[value.type='Literal']"({ key, value }) {
      const name = key.name ?? key.value;
      if (
        (spacing.test(name) && isRawSpacing(value.value)) ||
        (color.test(name) && !neutralColors.has(value.value))
      ) {
        report(value);
      }
    },
    "JSXAttribute[name.name='gap'] > JSXExpressionContainer > Literal"(node) {
      if (isRawSpacing(node.value)) {
        report(node);
      }
    },
  }),
);

const namedButton = rule(
  'Tombol tanpa teks butuh aria-label dari messages.ts (coding-standards.md §3).',
  (report) => ({
    'JSXElement[openingElement.name.name=/^(Button|ButtonLink)$/]'({ openingElement, children }) {
      const readable = children.some(
        (child) => child.type !== 'JSXText' || letter.test(child.value),
      );
      if (!readable && attribute(openingElement, 'aria-label') === undefined) {
        report(openingElement);
      }
    },
  }),
);

const shownAttribute =
  /^(title|label|placeholder|description|extra|help|alt|okText|cancelText|subTitle|aria-label)$/;

const screenText = rule(
  'Teks di layar diambil dari src/lib/messages.ts, dengan Label UI dari GLOSSARY.md (coding-standards.md §3).',
  (report) => ({
    JSXText(node) {
      if (letter.test(node.value)) {
        report(node);
      }
    },
    'JSXAttribute > Literal'(node) {
      if (shownAttribute.test(node.parent.name.name) && letter.test(String(node.value))) {
        report(node);
      }
    },
  }),
);

export const uiRules = {
  rules: {
    'table-scroll': tableScroll,
    'token-values': tokenValues,
    'named-button': namedButton,
    'screen-text': screenText,
  },
};
