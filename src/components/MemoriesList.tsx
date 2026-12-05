import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { deleteImportantMemory, listAllMemories } from "@/context/long-term-memory";

function safeList() {
  try {
    return listAllMemories().reverse();
  } catch {
    return [];
  }
}

/** Notes tab → Memories: what OfflineMate remembers from "remember…" messages, newest first, each with Delete. */
export function MemoriesList() {
  const [memories, setMemories] = useState(safeList);
  // Chat can add memories while this tab stays open, so read them again when it's shown.
  useFocusEffect(useCallback(() => setMemories(safeList()), []));

  const confirmDelete = (id: string) =>
    Alert.alert("Delete memory", "OfflineMate won't use it in answers anymore.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          deleteImportantMemory(id);
          setMemories(safeList());
        },
      },
    ]);

  return (
    <ScrollView style={styles.list}>
      {memories.length === 0 ? (
        <Text style={styles.empty}>
          Start a message in Chat with &ldquo;remember&rdquo;, like &ldquo;Remember my locker code is 42&rdquo;, and it shows up here.
          OfflineMate uses memories in later answers.
        </Text>
      ) : null}
      {memories.map((m) => (
        <View key={m.id} style={styles.item}>
          <View style={styles.text}>
            <Text style={styles.content}>{m.content}</Text>
            <Text style={styles.date}>
              {new Date(m.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
            </Text>
          </View>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`Delete memory ${m.content}`}
            onPress={() => confirmDelete(m.id)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={styles.delete}>Delete</Text>
          </TouchableOpacity>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  empty: { color: "#9ca3af", lineHeight: 20, paddingHorizontal: 4, paddingTop: 4 },
  item: { flexDirection: "row", alignItems: "flex-start", gap: 12, backgroundColor: "#111827", borderRadius: 10, padding: 12, marginBottom: 8 },
  text: { flex: 1, gap: 4 },
  content: { color: "#e5e7eb", fontSize: 15, lineHeight: 21 },
  date: { color: "#6b7280", fontSize: 12 },
  delete: { color: "#f87171", fontWeight: "600", fontSize: 15 },
});
