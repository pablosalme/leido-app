import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInThisContext } from 'node:vm';

// The widget runs in browsers. This is the small part of the DOM it uses, so
// it can be rendered here against the real API and against odd answers.
export class FakeNode {
  childNodes: FakeNode[] = [];
  parentNode: FakeNode | null = null;
  append(...nodes: (FakeNode | string)[]): void {
    for (const node of nodes) {
      const child = typeof node === 'string' ? new FakeText(node) : node;
      child.parentNode?.removeChild(child);
      child.parentNode = this;
      this.childNodes.push(child);
    }
  }
  removeChild(child: FakeNode): void {
    this.childNodes = this.childNodes.filter((node) => node !== child);
    child.parentNode = null;
  }
  replaceChildren(...nodes: (FakeNode | string)[]): void {
    for (const node of this.childNodes) node.parentNode = null;
    this.childNodes = [];
    this.append(...nodes);
  }
  replaceWith(node: FakeNode): void {
    const parent = this.parentNode;
    if (!parent) return;
    const index = parent.childNodes.indexOf(this);
    node.parentNode = parent;
    parent.childNodes[index] = node;
    this.parentNode = null;
  }
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get textContent(): string {
    return this.childNodes.map((node) => node.textContent).join('');
  }
  set textContent(value: string) {
    this.replaceChildren(String(value));
  }
}

export class FakeText extends FakeNode {
  readonly data: string;
  constructor(data: string) {
    super();
    this.data = data;
  }
  override get textContent(): string {
    return this.data;
  }
}

export class FakeElement extends FakeNode {
  tagName: string;
  attributes = new Map<string, string>();
  listeners = new Map<string, (() => void)[]>();
  style: Record<string, string> & { setProperty(name: string, value: string): void } = Object.assign(Object.create(null), {
    setProperty(this: Record<string, string>, name: string, value: string) {
      this[name] = value;
    },
  });
  constructor(tag = 'div') {
    super();
    this.tagName = tag.toUpperCase();
  }
  get className(): string {
    return this.attributes.get('class') ?? '';
  }
  set className(value: string) {
    this.attributes.set('class', value);
  }
  get classList() {
    return {
      add: (name: string) => {
        this.className = `${this.className} ${name}`.trim();
      },
      contains: (name: string) => this.className.split(/\s+/).includes(name),
    };
  }
  set src(value: string) {
    this.setAttribute('src', value);
  }
  get src(): string {
    return this.getAttribute('src') ?? '';
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  setAttribute(name: string, value: string): void {
    const previous = this.getAttribute(name);
    this.attributes.set(name, String(value));
    const observed = (this.constructor as { observedAttributes?: string[] }).observedAttributes;
    if (observed?.includes(name)) (this as unknown as Widget).attributeChangedCallback?.(name, previous, String(value));
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
  addEventListener(type: string, listener: () => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  dispatch(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) listener();
  }
}

class FakeHTMLElement extends FakeElement {
  shadow: FakeElement | null = null;
  isConnected = false;
  attachShadow(): FakeElement {
    this.shadow = new FakeElement('#shadow-root');
    return this.shadow;
  }
}

export type Widget = FakeHTMLElement & {
  connectedCallback(): void;
  attributeChangedCallback(name: string, previous: string | null, value: string): void;
};

export const registry = new Map<string, new () => Widget>();
Object.assign(globalThis, {
  HTMLElement: FakeHTMLElement,
  location: { href: 'https://host.example/page' },
  document: {
    currentScript: null,
    createElement: (tag: string) => {
      const custom = registry.get(tag);
      if (custom) {
        const widget = new custom();
        widget.tagName = tag.toUpperCase();
        return widget;
      }
      return new FakeElement(tag);
    },
    createElementNS: (_namespace: string, tag: string) => new FakeElement(tag),
  },
  customElements: {
    get: (name: string) => registry.get(name),
    define: (name: string, constructor: new () => Widget) => registry.set(name, constructor),
  },
});

export const source = readFileSync(new URL('../public/widget.js', import.meta.url), 'utf8');
// Named, so a stack trace shows when the widget itself calls something.
runInThisContext(source, { filename: 'widget.js' });

// Helpers to look at what a widget drew.
export const walk = (node: FakeNode, visit: (element: FakeElement) => void): void => {
  for (const child of node.childNodes) {
    if (child instanceof FakeElement) {
      visit(child);
      walk(child, visit);
    }
  }
};
export const all = (node: FakeNode, className: string): FakeElement[] => {
  const found: FakeElement[] = [];
  walk(node, (element) => {
    if (element.className.split(/\s+/).includes(className)) found.push(element);
  });
  return found;
};
export const one = (node: FakeNode, className: string): FakeElement => {
  const [found] = all(node, className);
  assert.ok(found, `no .${className}`);
  return found;
};
// Visible text: what is not hidden from sight (screen-reader-only text is left out).
export const visible = (node: FakeNode): string => {
  if (node instanceof FakeText) return node.data;
  if (node instanceof FakeElement && (node.tagName === 'STYLE' || node.classList.contains('sr'))) return '';
  return node.childNodes.map(visible).join('');
};
// Text a screen reader gets: everything except what is aria-hidden.
export const spoken = (node: FakeNode): string => {
  if (node instanceof FakeText) return node.data;
  if (node instanceof FakeElement && (node.tagName === 'STYLE' || node.getAttribute('aria-hidden') === 'true')) return '';
  return node.childNodes.map(spoken).join('');
};

export const pause = () => new Promise((resolve) => setTimeout(resolve, 5));

// A widget put on the page, and taken off it again, as a browser would.
export function create(attributes: Record<string, string>): Widget {
  const widget = (globalThis as unknown as { document: { createElement(tag: string): Widget } }).document.createElement('leido-widget');
  for (const [name, value] of Object.entries(attributes)) widget.setAttribute(name, value);
  connect(widget);
  assert.ok(widget.shadow);
  return widget;
}
export const connect = (widget: Widget) => {
  widget.isConnected = true;
  widget.connectedCallback();
};
export const disconnect = (widget: Widget) => {
  widget.isConnected = false;
};
// Something to wait for, opened from outside: holds an answer back.
export function gate(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

// Lets answers that are not held back arrive and be drawn.
export async function settle(rounds = 20): Promise<void> {
  for (let round = 0; round < rounds; round += 1) await pause();
}

// Connects a widget and waits until it has drawn its data, or given up.
export async function mount(attributes: Record<string, string>): Promise<FakeElement> {
  const widget = create(attributes);
  await pause();
  const [screen] = all(widget.shadow as FakeElement, 'screen');
  assert.ok(screen);
  for (let round = 0; round < 400 && (screen.getAttribute('aria-busy') !== null || !screen.firstChild); round += 1) await pause();
  assert.equal(screen.getAttribute('aria-busy'), null, 'the widget is still loading');
  return widget.shadow as FakeElement;
}
