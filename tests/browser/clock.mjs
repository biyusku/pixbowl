// `node --import` ile derlenmiş sunucudan önce yüklenir: saat CLOCK_START'tan başlar ve işler.
// Yalnızca test klasöründedir; üretim kodunda saati değiştiren bir yol yoktur.
const RealDate = Date;
const offset = RealDate.parse(process.env.CLOCK_START) - RealDate.now();

globalThis.Date = class Date extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(RealDate.now() + offset);
    else super(...args);
  }
  static now() {
    return RealDate.now() + offset;
  }
};
