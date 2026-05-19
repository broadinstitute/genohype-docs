/**
 * A Remark plugin that transforms a sequence of an image (or code block) and a specially
 * formatted blockquote into an HTML <figure> with a <figcaption>.
 *
 * Syntax for images:
 * ![Alt text](./image.png)
 * > !fig Caption for the image.
 *
 * Syntax for code blocks (e.g., asciinema):
 * ```asciinema
 * { "src": "./demo.cast" }
 * ```
 * > !fig Caption for the recording.
 */

function mdastToHtml(node) {
  if (node.type === 'inlineCode') {
    return `<code>${escapeHtml(node.value)}</code>`;
  }

  let html = '';
  if ('value' in node) {
    html += escapeHtml(node.value);
  }
  if (node.children) {
    for (const child of node.children) {
      html += mdastToHtml(child);
    }
  }
  return html;
}

function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function mdastToText(node) {
  let text = '';
  if ('value' in node) {
    text += node.value;
  }
  if (node.children) {
    for (const child of node.children) {
      text += mdastToText(child);
    }
  }
  return text;
}

export default function remarkImageCaptions() {
  return (tree) => {
    for (let i = 0; i < tree.children.length; i++) {
      const currentNode = tree.children[i];

      const isImageParagraph =
        currentNode.type === 'paragraph' &&
        currentNode.children.length === 1 &&
        currentNode.children[0].type === 'image';

      const isCodeBlock = currentNode.type === 'code';

      if (!isImageParagraph && !isCodeBlock) {
        continue;
      }

      const nextNode = tree.children[i + 1];
      if (!nextNode || nextNode.type !== 'blockquote') {
        continue;
      }

      const captionText = mdastToText(nextNode).trim();

      if (captionText.toLowerCase().startsWith('!fig')) {
        const fullHtml = mdastToHtml(nextNode).trim();
        const finalCaption = fullHtml.replace(/^!fig\s*/i, '');

        if (isImageParagraph) {
          const imageNode = currentNode.children[0];
          const figureNode = {
            type: 'paragraph',
            children: [
              { type: 'html', value: '<figure>' },
              imageNode,
              { type: 'html', value: `<figcaption>${finalCaption}</figcaption></figure>` }
            ],
            data: { hName: 'figure', hProperties: {} }
          };

          tree.children.splice(i, 2, figureNode);
        } else {
          tree.children.splice(i, 2,
            { type: 'html', value: '<figure class="code-figure">' },
            currentNode,
            { type: 'html', value: `<figcaption>${finalCaption}</figcaption></figure>` }
          );
          i += 2;
          continue;
        }
      }
    }
  };
}
