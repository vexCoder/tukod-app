import {afterEach, describe, expect, it} from 'vite-plus/test';
import {focusBack} from './focus';

/** A trigger, a popup with an input in it, and an input outside both. */
function setUp() {
  document.body.innerHTML = `
    <button id="trigger">Labels</button>
    <div id="popup"><input id="inside" /></div>
    <input id="outside" />`;
  const get = (id: string) => document.getElementById(id) as HTMLElement;
  return {
    trigger: get('trigger'),
    popup: get('popup'),
    inside: get('inside'),
    outside: get('outside'),
  };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('focusBack', () => {
  it('takes focus out of the closed popup, back to its trigger', () => {
    const {trigger, popup, inside} = setUp();
    inside.focus();

    focusBack(trigger, popup);

    expect(document.activeElement).toBe(trigger);
  });

  it('gives focus back to the trigger when closing left it nowhere', () => {
    const {trigger, popup, inside} = setUp();
    inside.focus();
    popup.remove();
    expect(document.activeElement).toBe(document.body);

    focusBack(trigger, null);

    expect(document.activeElement).toBe(trigger);
  });

  it('leaves focus where the person put it, outside the popup', () => {
    const {trigger, popup, outside} = setUp();
    outside.focus();

    focusBack(trigger, popup);

    expect(document.activeElement).toBe(outside);
  });
});
