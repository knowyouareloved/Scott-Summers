// The one DOM builder the page's modules share. Text is always appended as text nodes, so
// nothing a bank wrote into a CSV is ever parsed as HTML.

/** h('td', 'num', 'text', node, …) → element. null and false children are skipped. */
export function h(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const c of children) if (c != null && c !== false) node.append(c);
  return node;
}

/**
 * Words for a screen reader that are not shown. The pattern used wherever a control shows
 * less than it means: the visible text stays the start of the control's name (so someone who
 * speaks to their computer can say what they see), and this adds the rest. An aria-label would
 * replace the visible text instead.
 */
export const unseen = text => h('span', 'sr-only', text);

/** A button that submits nothing. `onClick` gets the button: what the focus goes back to later. */
export function button(label, className, onClick) {
  const b = h('button', className, label);
  b.type = 'button';
  if (onClick) b.addEventListener('click', () => onClick(b));
  return b;
}

/** The button that closes a message, a sheet or a dialog: a cross for the eye, `word` for the name. */
export function closeButton(word, onClick) {
  const cross = h('span', '', '✕');
  cross.setAttribute('aria-hidden', 'true');
  const b = button(cross, 'close', onClick);
  b.append(unseen(word));
  return b;
}

/** The arrow at the end of a <summary>; it turns when its <details> is open. */
export function chevron() {
  const arrow = h('span', 'chevron');
  arrow.setAttribute('aria-hidden', 'true');
  return arrow;
}

/** A CSV file as a download. The byte order mark tells Excel that it is UTF-8: without it a double
 *  click on the file shows "CAFÃ‰". The import skips the mark. */
export const downloadCSV = (fileName, text) => download(fileName, `\ufeff${text}`);

/** Hand `text` to the browser as a file download. Built in the tab: nothing is requested. */
export function download(fileName, text, type = 'text/csv') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(a.href);
}
