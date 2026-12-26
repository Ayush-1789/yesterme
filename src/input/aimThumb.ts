/** The thumb on Fire or Grab: pressing uses the button, dragging it aims. */
export class AimThumb {
  /** Where it was dragged to, until it lets go. Null: it has not aimed. */
  aim: number | null = null;
  private held = false;
  private used = false;
  private tapped = false;
  private waited = 0;

  /**
   * wait: how many ticks a thumb that has not aimed yet holds back, so that the first shot goes
   * where the drag ends up. A quick tap still counts.
   */
  constructor(private readonly wait: number) {}

  press(): void {
    this.held = true;
    this.used = false;
    this.waited = 0;
    this.aim = null;
  }

  drag(aim: number): void {
    if (this.held) this.aim = aim;
  }

  release(): void {
    if (this.held && !this.used) this.tapped = true;
    this.held = false;
  }

  dropTap(): void {
    this.tapped = false;
  }

  clear(): void {
    this.held = this.tapped = false;
    this.aim = null;
  }

  /** Once per tick: whether the button is down, and where it aims. */
  read(): { down: boolean; aim: number | null } {
    const { aim } = this;
    const on = this.held && (aim !== null || this.waited++ >= this.wait);
    if (on) this.used = true;
    const down = on || this.tapped;
    this.tapped = false;
    // The last shot of a thumb that has let go still goes where it pointed.
    if (!this.held) this.aim = null;
    return { down, aim };
  }
}
