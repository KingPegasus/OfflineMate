import { useEffect, useLayoutEffect, useRef, useState, type ComponentRef } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollView } from "react-native";
import { KeyboardEvents, useKeyboardState } from "react-native-keyboard-controller";
import { ChatScrollFollower, type ScrollPosition } from "@/utils/chat-scroll";

type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;

function positionOf({ nativeEvent: e }: ScrollEvent): ScrollPosition {
  return { offsetY: e.contentOffset.y, viewHeight: e.layoutMeasurement.height, contentHeight: e.contentSize.height };
}

/**
 * Keeps Chat's newest message on screen; `ChatScrollFollower` has the rules. `contentKey` changes
 * whenever something is added to the chat.
 */
export function useChatScroll(conversationId: string | null, contentKey: string, isEmpty: boolean) {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [follower] = useState(() => new ChatScrollFollower());
  // The message box slides up over the messages by this much, so they need the same space below them.
  const keyboardHeight = useKeyboardState((state) => state.height);

  useLayoutEffect(() => {
    // Not animated: it has to keep up with replies as they're written.
    follower.attach(() => scrollRef.current?.scrollToEnd({ animated: false }));
    return () => follower.attach(null);
  }, [follower]);

  // Layout effects run before the new content's size is reported, so it counts as new.
  useLayoutEffect(() => {
    follower.setEmpty(isEmpty);
    follower.contentAdded();
  }, [follower, contentKey, isEmpty, keyboardHeight]);

  useLayoutEffect(() => {
    follower.goToEnd();
    // Two chats can be the same height, and then no size change is reported.
    const frame = requestAnimationFrame(() => follower.viewResized());
    return () => cancelAnimationFrame(frame);
  }, [follower, conversationId]);

  // While the keyboard moves, its space is added and the tab bar hides at nearly the same time, so a
  // scroll then can come too early and leave the newest message behind the keyboard (about 1 in 4 times
  // on the Pixel emulator). Check again once it has stopped.
  useEffect(() => {
    const subscriptions = (["keyboardDidShow", "keyboardDidHide"] as const).map((event) =>
      KeyboardEvents.addListener(event, () => follower.viewResized()),
    );
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, [follower]);

  return {
    scrollRef,
    keyboardHeight,
    goToEnd: () => follower.goToEnd(),
    scrollProps: {
      onTouchStart: () => follower.touched(),
      onScrollBeginDrag: () => follower.dragStarted(),
      onScrollEndDrag: (e: ScrollEvent) => follower.scrollEnded(positionOf(e)),
      onMomentumScrollBegin: () => follower.flingStarted(),
      onMomentumScrollEnd: (e: ScrollEvent) => follower.scrollEnded(positionOf(e)),
      onContentSizeChange: () => follower.contentResized(),
      onLayout: () => follower.viewResized(),
    },
  };
}
