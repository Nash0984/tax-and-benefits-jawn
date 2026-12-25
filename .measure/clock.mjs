const Real = Date; const shift = Number(process.env.CLOCK_SHIFT_DAYS ?? 0) * 86400000;
if (shift) {
  globalThis.Date = class Date extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift); } static now() { return Real.now() + shift; } };
  Object.defineProperty(globalThis.Date, 'name', { value: 'Date' });
}
