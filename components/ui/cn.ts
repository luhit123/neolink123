/** Joins class names, skipping falsy values. */
export const cn = (...classes: Array<string | false | null | undefined | 0>): string =>
  classes.filter(Boolean).join(' ');
