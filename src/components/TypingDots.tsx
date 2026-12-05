import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from "react-native";

export const TYPING_DOT_COLOR = "#ffcf3f";

/**
 * Three gold dots that pulse one after another while OfflineMate is working on a reply. With Reduce
 * motion on they stay still.
 */
export function TypingDots({ size = 8 }: { size?: number }) {
  const [values] = useState(() => [0, 1, 2].map(() => new Animated.Value(0.3)));
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => mounted && setReduceMotion(on));
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      values.forEach((v) => v.setValue(0.8));
      return;
    }
    const pulse = (v: Animated.Value) =>
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 300, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0.3, duration: 300, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      ]);
    const loop = Animated.loop(
      Animated.sequence([Animated.stagger(160, values.map(pulse)), Animated.delay(200)]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduceMotion, values]);

  return (
    <View style={styles.row}>
      {values.map((v, i) => (
        <Animated.View
          key={i}
          style={[
            styles.dot,
            { width: size, height: size, borderRadius: size / 2 },
            {
              opacity: v,
              transform: [{ scale: v.interpolate({ inputRange: [0.3, 1], outputRange: [0.8, 1.15] }) }],
            },
          ]}
        />
      ))}
    </View>
  );
}

/** Where the reply will appear: an empty assistant bubble with the dots, until the first words arrive. */
export function TypingBubble() {
  return (
    <View
      style={styles.bubble}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="OfflineMate is writing a reply"
      accessibilityLiveRegion="polite"
    >
      <TypingDots />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { backgroundColor: TYPING_DOT_COLOR },
  bubble: {
    alignSelf: "flex-start",
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1f2937",
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 8,
  },
});
