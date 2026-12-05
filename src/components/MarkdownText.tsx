import { Text } from "react-native";
import type { StyleProp, TextStyle } from "react-native";
import { parseBoldSegments } from "@/utils/bold-segments";

interface MarkdownTextProps {
  text: string;
  style?: StyleProp<TextStyle>;
  boldStyle?: StyleProp<TextStyle>;
}

export function MarkdownText({ text, style, boldStyle }: MarkdownTextProps) {
  const segments = parseBoldSegments(text);

  return (
    <Text style={style}>
      {segments.map((segment, idx) => (
        <Text key={`${idx}-${segment.text}`} style={segment.bold ? boldStyle : undefined}>
          {segment.text}
        </Text>
      ))}
    </Text>
  );
}

