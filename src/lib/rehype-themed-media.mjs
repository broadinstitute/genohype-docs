import { visit } from 'unist-util-visit';
import path from 'path';

/**
 * A Rehype plugin to transform themed images and videos.
 * It finds <img> tags with a src ending in '#themed' and replaces them
 * with a <span> wrapper containing both light and dark versions of the image or video.
 */
export default function rehypeThemedMedia() {
  return (tree) => {
    visit(tree, 'element', (node) => {
      if (node.tagName === 'img' && node.properties?.src?.endsWith('#themed')) {
        const originalSrc = node.properties.src.replace('#themed', '');
        const { dir, name, ext } = path.parse(originalSrc);

        const lightSrc = path.join(dir, `${name}-light${ext}`);
        const darkSrc = path.join(dir, `${name}-dark${ext}`);

        const originalProps = { ...node.properties };
        delete originalProps.src;

        const isVideo = ['.mp4', '.webm', '.mov'].includes(ext.toLowerCase());

        if (isVideo) {
          node.tagName = 'span';
          node.properties = { className: ['themed-video-wrapper'] };
          node.children = [
            {
              type: 'element',
              tagName: 'video',
              properties: {
                src: lightSrc,
                className: ['themed-video-light'],
                autoplay: true,
                loop: true,
                muted: true,
                playsinline: true
              },
              children: [{ type: 'text', value: 'Your browser does not support the video tag.' }]
            },
            {
              type: 'element',
              tagName: 'video',
              properties: {
                src: darkSrc,
                className: ['themed-video-dark'],
                autoplay: true,
                loop: true,
                muted: true,
                playsinline: true
              },
              children: [{ type: 'text', value: 'Your browser does not support the video tag.' }]
            }
          ];
        } else {
          node.tagName = 'span';
          node.properties = { className: ['themed-image-wrapper'] };
          node.children = [
            {
              type: 'element',
              tagName: 'img',
              properties: { ...originalProps, src: lightSrc, className: ['themed-image-light'] },
              children: []
            },
            {
              type: 'element',
              tagName: 'img',
              properties: { ...originalProps, src: darkSrc, className: ['themed-image-dark'] },
              children: []
            }
          ];
        }
      }
    });
  };
}
