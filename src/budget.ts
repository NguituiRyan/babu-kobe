// A daily cap on Claude turns across every call. The demo page's simulator is
// open to anyone, so this bounds what a busy (or abusive) day can cost. When
// the cap is reached, calls carry on with the offline brain.

export class TurnBudget {
  private day = "";
  private used = 0;
  private warned = false;

  constructor(
    private cap: number,
    private clock: () => Date = () => new Date(),
  ) {}

  /** Takes one turn from today's budget. False when it is spent (cap 0 = unlimited). */
  take(): boolean {
    if (this.cap <= 0) return true;
    const today = this.clock().toISOString().slice(0, 10);
    if (today !== this.day) {
      this.day = today;
      this.used = 0;
      this.warned = false;
    }
    if (this.used >= this.cap) {
      if (!this.warned) console.warn(`[budget] ${this.cap} Claude turns used today; the offline brain answers until midnight UTC`);
      this.warned = true;
      return false;
    }
    this.used++;
    return true;
  }

  get usedToday() {
    return this.used;
  }
}
