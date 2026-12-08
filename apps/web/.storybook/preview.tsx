import type { Preview } from '@storybook/react-vite';
import '../src/components/fonts';
import '../src/components/theme.css';

// The page of a story is the page of the app: the same fonts and theme (so the grey canvas and Onest come from
// theme.css, not from here) and lang="bg", as in index.html.
document.documentElement.lang = 'bg';

const preview: Preview = {
  parameters: { layout: 'padded' },
};

export default preview;
