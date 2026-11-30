// Helpers for tests that measure where things sit on the page.
import type {ReactNode} from 'react';
import {page} from 'vite-plus/test/browser';
import {styleOf} from './test-utils';

/** An element's padding, top, right, bottom and left, in pixels. */
export function padding(element: Element): [number, number, number, number] {
  const style = styleOf(element);
  return [
    parseFloat(style.paddingTop),
    parseFloat(style.paddingRight),
    parseFloat(style.paddingBottom),
    parseFloat(style.paddingLeft),
  ];
}

/** Where an element is on the page. */
export const box = (element: Element) => element.getBoundingClientRect();

/** The element whose text is exactly this. */
export const byText = (text: string) =>
  page.getByText(text, {exact: true}).element();

/** A page area of the given size, like the one between the sidebar and the chat. */
export function Area({
  width = 800,
  height = 600,
  children,
}: {
  width?: number;
  height?: number;
  children: ReactNode;
}) {
  return (
    <div data-testid="area" style={{width, height, overflow: 'auto'}}>
      {children}
    </div>
  );
}

/** The page area Area drew. */
export const area = () => page.getByTestId('area').element();
