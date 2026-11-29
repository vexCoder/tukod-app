import type {Preview} from '@storybook/react-vite';
import {MotionProvider} from '../src/layout/MotionProvider';
import './preview.css';

/** Every story moves the way the app does. */
const preview: Preview = {
  decorators: [
    Story => (
      <MotionProvider>
        <Story />
      </MotionProvider>
    ),
  ],
};

export default preview;
