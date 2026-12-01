import type { ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { keyboardOverlap } from "@/utils/layout";

type Props = {
  /** Space below the message box that the keyboard fills first (`spaceBelowComposer`). */
  spaceBelow: number;
  onComposerHeight: (height: number) => void;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
};

/**
 * Keeps Chat's message box just above the keyboard. The library's `KeyboardStickyView` moves by the
 * keyboard's whole height plus a fixed offset. In tabletop posture the keyboard may not reach the message
 * box at all, so this moves it only by the part that covers it.
 */
export function ComposerKeyboardView({ spaceBelow, onComposerHeight, style, children }: Props) {
  // Negative while the keyboard is open.
  const { height } = useReanimatedKeyboardAnimation();
  const lift = useAnimatedStyle(
    () => ({ transform: [{ translateY: -keyboardOverlap(-height.value, spaceBelow) }] }),
    [spaceBelow],
  );

  return (
    <Animated.View style={[style, lift]}>
      <View onLayout={(e) => onComposerHeight(e.nativeEvent.layout.height)}>{children}</View>
    </Animated.View>
  );
}
