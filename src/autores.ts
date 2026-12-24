// Bilgisayar yetişemezse çizim çözünürlüğünü kademe kademe düşürür (geri yükseltmez, gidip gelmesin)
export class AutoRes {
  private times: number[] = [];
  private skip = 30; // açılıştaki takılmalar sayılmaz
  constructor(public ratio: number, private min: number, private apply: () => void) {}
  frame(ms: number): void {
    if (this.skip > 0) { this.skip--; return; }
    if (ms > 400) return; // sekme arkadaydı
    this.times.push(ms);
    if (this.times.length < 40) return;
    const mid = this.times.sort((a, b) => a - b)[20];
    this.times = [];
    if (mid < 28 || this.ratio <= this.min) return;
    this.ratio = Math.max(this.min, this.ratio * (mid > 45 ? 0.7 : 0.85));
    this.skip = 10;
    this.apply();
  }
}
