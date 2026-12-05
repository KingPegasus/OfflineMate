import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { createNote, deleteNote, listNotes, type NoteRow } from "@/db/notes-repository";
import { useBreakpoint, useHingeSplit } from "@/hooks/useBreakpoint";
import { LIST_PANE_WIDTH, READABLE_MAX_WIDTH } from "@/utils/layout";
import { formatFullTime } from "@/utils/chat-time";
import { MemoriesList } from "@/components/MemoriesList";

const PANE_GAP = 16;

/** A title for a note saved without one: its first few words. */
function noteTitleFromText(text: string): string {
  const firstLine = text.split(/\r?\n/)[0]!.trim();
  if (firstLine.length <= 40) return firstLine;
  // Cut at a word, and drop the punctuation it ends on: "…Friday at 3pm.…" read oddly.
  return `${firstLine
    .slice(0, 40)
    .replace(/\s+\S*$/, "")
    .replace(/[\s.,;:!?]+$/, "")}…`;
}

export default function NotesScreen() {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [, setRefreshKey] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<"notes" | "memories">("notes");
  const { isWide, isTwoPane, hinge } = useBreakpoint();
  // Book posture on a half-opened foldable: list on one side of the fold, the note on the other.
  const {
    ref: bookRef,
    onLayout: onBookLayout,
    split: bookSplit,
  } = useHingeSplit(isTwoPane && hinge?.posture === "book" ? hinge : null);
  // Chat can add notes while this tab stays open in the background, so read them again when it's shown.
  useFocusEffect(
    useCallback(() => {
      setRefreshKey((k) => k + 1);
    }, []),
  );
  const notes = listNotes(20);
  // Two-pane: show the tapped note, or the newest one until the user picks another.
  const selectedNote = notes.find((n) => n.id === selectedId) ?? notes[0] ?? null;

  const confirmDelete = (note: NoteRow) => {
    Alert.alert(
      "Delete note",
      "Remove this note from your device? Chat won't find it anymore either.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            deleteNote(note.id);
            if (note.id === selectedId) setSelectedId(null);
            setRefreshKey((k) => k + 1);
          },
        },
      ],
    );
  };

  const deleteButton = (note: NoteRow) => (
    <TouchableOpacity
      accessibilityLabel={`Delete note ${note.title}`}
      onPress={() => confirmDelete(note)}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
    >
      <Text style={styles.deleteLabel}>Delete</Text>
    </TouchableOpacity>
  );

  const composer = (
    <View style={styles.card}>
      {/* The header already says "Notes"; this card is the form for a new one. */}
      <Text style={styles.title}>Add a note</Text>
      <TextInput
        value={title}
        onChangeText={setTitle}
        placeholder="Title (optional)"
        placeholderTextColor="#6b7280"
        disableFullscreenUI
        style={styles.input}
      />
      <TextInput
        value={content}
        onChangeText={setContent}
        placeholder="Write your note…"
        placeholderTextColor="#6b7280"
        disableFullscreenUI
        style={[styles.input, styles.multiline]}
        multiline
      />
      {/* A real button, greyed out until there's something to save. It used to be a text link that did
          nothing unless both fields were filled. The title is optional: it falls back to the first words. */}
      <Pressable
        style={[styles.save, !content.trim() && styles.saveDisabled]}
        disabled={!content.trim()}
        accessibilityRole="button"
        accessibilityState={{ disabled: !content.trim() }}
        onPress={() => {
          const text = content.trim();
          if (!text) return;
          const id = createNote(title.trim() || noteTitleFromText(text), text);
          setTitle("");
          setContent("");
          setSelectedId(id);
          setRefreshKey((k) => k + 1);
        }}
      >
        <Text style={styles.saveText}>Save note</Text>
      </Pressable>
    </View>
  );

  // Notes you write, and memories Chat keeps from "remember…" messages. Both are things OfflineMate keeps for you.
  const viewSwitch = (
    <View style={styles.segments} accessibilityRole="tablist">
      {(["notes", "memories"] as const).map((v) => (
        <Pressable
          key={v}
          style={[styles.segment, view === v && styles.segmentOn]}
          onPress={() => setView(v)}
          accessibilityRole="tab"
          accessibilityState={{ selected: view === v }}
        >
          <Text style={[styles.segmentText, view === v && styles.segmentTextOn]}>{v === "notes" ? "Notes" : "Memories"}</Text>
        </Pressable>
      ))}
    </View>
  );

  if (view === "memories") {
    return (
      <SafeAreaView style={styles.root} edges={isWide ? ["bottom"] : []}>
        <View style={[styles.column, isWide && styles.columnWide]}>
          {viewSwitch}
          <MemoriesList />
        </View>
      </SafeAreaView>
    );
  }

  if (isTwoPane) {
    return (
      <SafeAreaView style={styles.root} edges={isWide ? ["bottom"] : []}>
        <View
          style={[styles.panes, bookSplit && { gap: PANE_GAP + bookSplit.gap }]}
          ref={bookRef}
          onLayout={onBookLayout}
        >
          <View style={[styles.listPane, bookSplit && { width: bookSplit.leading - PANE_GAP / 2 }]}>
            {viewSwitch}
            {composer}
            <ScrollView style={styles.list}>
              {notes.map((note) => {
                const active = note.id === selectedNote?.id;
                return (
                  <TouchableOpacity
                    key={note.id}
                    style={[styles.note, active && styles.noteActive]}
                    onPress={() => setSelectedId(note.id)}
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={styles.noteTitle} numberOfLines={1}>
                      {note.title}
                    </Text>
                    <Text style={styles.body} numberOfLines={2}>
                      {note.content}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
          <View style={styles.detailPane}>
            {selectedNote ? (
              <ScrollView contentContainerStyle={styles.detailContent}>
                <View style={styles.noteHeader}>
                  <Text style={styles.detailTitle}>{selectedNote.title}</Text>
                  {deleteButton(selectedNote)}
                </View>
                <Text style={styles.detailMeta}>{formatFullTime(selectedNote.created_at)}</Text>
                <Text style={styles.detailBody}>{selectedNote.content}</Text>
              </ScrollView>
            ) : (
              <View style={styles.detailEmpty}>
                <Text style={styles.detailEmptyTitle}>No notes yet</Text>
                <Text style={styles.body}>Write one on the left. Notes stay on this device.</Text>
              </View>
            )}
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    // The header already covers the status bar; padding the top again left an empty band.
    <SafeAreaView style={styles.root} edges={isWide ? ["bottom"] : []}>
      <View style={[styles.column, isWide && styles.columnWide]}>
        {viewSwitch}
        {composer}
        <ScrollView style={styles.list}>
          {notes.length === 0 ? (
            <Text style={styles.emptyHint}>
              Notes you save here, or by saying “Add a note…” in Chat, show up below. You can ask Chat about them
              later, like “What did I save about the dentist?”
            </Text>
          ) : null}
          {notes.map((note) => (
            <View key={note.id} style={styles.note}>
              <View style={styles.noteHeader}>
                <Text style={styles.noteTitle} numberOfLines={2}>
                  {note.title}
                </Text>
                {deleteButton(note)}
              </View>
              <Text style={styles.body}>{note.content}</Text>
            </View>
          ))}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0b1020", padding: 16 },
  segments: { flexDirection: "row", backgroundColor: "#111827", borderRadius: 10, padding: 3, marginBottom: 12 },
  segment: { flex: 1, minHeight: 40, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  segmentOn: { backgroundColor: "#1e3a8a" },
  segmentText: { color: "#9ca3af", fontWeight: "700" },
  segmentTextOn: { color: "#f9fafb" },
  column: { flex: 1 },
  columnWide: { width: "100%", maxWidth: READABLE_MAX_WIDTH, alignSelf: "center" },
  card: { backgroundColor: "#111827", borderRadius: 14, padding: 16, marginBottom: 12 },
  title: { color: "#e5e7eb", fontSize: 18, fontWeight: "700", marginBottom: 8 },
  input: {
    backgroundColor: "#0b1020",
    color: "#e5e7eb",
    borderRadius: 10,
    padding: 10,
    marginBottom: 8,
  },
  multiline: { minHeight: 80, textAlignVertical: "top" },
  save: { backgroundColor: "#2563eb", borderRadius: 10, paddingVertical: 11, alignItems: "center", marginTop: 2 },
  saveDisabled: { backgroundColor: "#1e293b" },
  saveText: { color: "#f9fafb", fontWeight: "700" },
  emptyHint: { color: "#9ca3af", lineHeight: 20, paddingHorizontal: 4, paddingTop: 4 },
  list: { flex: 1 },
  note: { backgroundColor: "#111827", borderRadius: 10, padding: 12, marginBottom: 8 },
  noteActive: { borderWidth: 1, borderColor: "#60a5fa", backgroundColor: "#0f1b33" },
  noteHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 4,
  },
  noteTitle: { color: "#e5e7eb", fontWeight: "700", flex: 1 },
  deleteLabel: { color: "#f87171", fontWeight: "600", fontSize: 15 },
  body: { color: "#9ca3af" },
  panes: { flex: 1, flexDirection: "row", gap: PANE_GAP },
  listPane: { width: LIST_PANE_WIDTH + 40 },
  detailPane: { flex: 1, minWidth: 0, backgroundColor: "#111827", borderRadius: 14 },
  detailContent: { padding: 24, maxWidth: READABLE_MAX_WIDTH },
  detailTitle: { color: "#e5e7eb", fontSize: 22, fontWeight: "800", flex: 1 },
  detailMeta: { color: "#6b7280", fontSize: 12, marginBottom: 16 },
  detailBody: { color: "#d1d5db", fontSize: 16, lineHeight: 24 },
  detailEmpty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 6, padding: 24 },
  detailEmptyTitle: { color: "#e5e7eb", fontWeight: "700", fontSize: 16 },
});
