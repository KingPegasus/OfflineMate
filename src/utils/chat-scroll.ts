/** How close to the end (in dp) still counts as "at the end": about two lines and the space below them. */
export const NEAR_END_DP = 80;

export interface ScrollPosition {
  offsetY: number;
  viewHeight: number;
  contentHeight: number;
}

export function isNearEnd({ offsetY, viewHeight, contentHeight }: ScrollPosition): boolean {
  return contentHeight - viewHeight - offsetY <= NEAR_END_DP;
}

/**
 * Decides when Chat moves to its newest message (`useChatScroll` connects it to the screen):
 * - It follows new messages and replies while you're at the end. Scroll up and it stays there.
 * - Sending a message or opening a chat always goes to the end.
 * - It never moves while you're scrolling, or because of something you opened (such as a reply's
 *   thinking steps): a touch pauses it until new content arrives.
 * - An empty chat stays at the top, so its suggestions aren't scrolled away on small phones.
 */
export class ChatScrollFollower {
  private atEnd = true;
  private scrolling = false;
  private newContent = false;
  private scrollToEnd: (() => void) | null = null;
  private empty = true;

  /** The screen's own scrolling; null when it closes. */
  attach(scrollToEnd: (() => void) | null) {
    this.scrollToEnd = scrollToEnd;
  }

  setEmpty(empty: boolean) {
    this.empty = empty;
  }

  /** A message was sent or another chat was opened. */
  goToEnd() {
    this.atEnd = true;
    this.scrolling = false;
    this.contentAdded();
  }

  /** A message, part of a reply or an error was added. Call it before the screen lays it out. */
  contentAdded() {
    this.newContent = true;
  }

  touched() {
    this.newContent = false;
  }

  dragStarted() {
    this.scrolling = true;
  }

  /** The finger lifted or the fling ended. Called again if a fling follows. */
  scrollEnded(position: ScrollPosition) {
    this.scrolling = false;
    this.atEnd = isNearEnd(position);
  }

  /** The finger lifted, but the list is still moving. */
  flingStarted() {
    this.scrolling = true;
  }

  contentResized() {
    if (this.newContent) this.follow();
  }

  /** The visible area changed: the keyboard, a rotation, or a fold. */
  viewResized() {
    this.follow();
  }

  private follow() {
    if (this.atEnd && !this.scrolling && !this.empty) this.scrollToEnd?.();
  }
}
