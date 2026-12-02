import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import {
  currentSummary,
  makeKey,
  restoreBackup,
  saveBackup,
  startWeekly,
  unlockBackup,
  type BackupOptions,
} from "@/backup/backup-service";
import { describeSummary, MIN_PASSWORD_LENGTH, type BackupContent, type BackupEnvelope } from "@/backup/backup-format";
import { useSettingsStore } from "@/stores/settings-store";
import { DIALOG_MAX_WIDTH } from "@/utils/layout";

function OptionSwitch({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={styles.option}>
      <View style={styles.optionText}>
        <Text style={styles.optionLabel} onPress={() => onChange(!value)}>
          {label}
        </Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ false: "#374151", true: "#2563eb" }}
        thumbColor="#f9fafb"
        accessibilityLabel={label}
      />
    </View>
  );
}

function Dialog({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
        <View style={styles.card}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.cardContent}>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Buttons({
  cancel,
  primary,
  onPrimary,
  busy,
  disabled,
}: {
  cancel: () => void;
  primary: string;
  onPrimary: () => void;
  busy?: boolean;
  disabled?: boolean;
}) {
  return (
    <View style={styles.buttons}>
      <Pressable style={styles.secondary} onPress={cancel} disabled={busy} accessibilityRole="button">
        <Text style={styles.secondaryText}>Cancel</Text>
      </Pressable>
      <Pressable
        style={[styles.primary, (disabled || busy) && styles.primaryDisabled]}
        onPress={onPrimary}
        disabled={disabled || busy}
        accessibilityRole="button"
      >
        {busy ? <ActivityIndicator color="#f9fafb" /> : <Text style={styles.primaryText}>{primary}</Text>}
      </Pressable>
    </View>
  );
}

/** "Save a backup": what to include, an optional password, and weekly copies. Then Android's "Save as". */
/** Mount it only while it's open, so each time starts with fresh choices. */
export function SaveBackupDialog({ onClose, weeklyFirst }: { onClose: (saved: boolean) => void; weeklyFirst?: boolean }) {
  const [summary] = useState(currentSummary);
  const [includeChats, setIncludeChats] = useState(true);
  const [includePhotos, setIncludePhotos] = useState(true);
  const [usePassword, setUsePassword] = useState(true);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [weekly, setWeekly] = useState(Boolean(weeklyFirst));
  const [busy, setBusy] = useState(false);

  const passwordProblem = !usePassword
    ? null
    : password.length < MIN_PASSWORD_LENGTH
      ? `Use at least ${MIN_PASSWORD_LENGTH} characters.`
      : password !== again
        ? "The two passwords don't match."
        : null;
  const chats = summary.hasChats && includeChats;
  const what = describeSummary({
    notes: summary.notes,
    memories: summary.memories,
    chats: chats ? summary.chats : 0,
    photos: chats && includePhotos ? summary.photos : 0,
  });

  const save = async () => {
    setBusy(true);
    try {
      const options: BackupOptions = { includeChats: chats, includePhotos: chats && includePhotos };
      const key = usePassword ? await makeKey(password) : null;
      const result = await saveBackup(options, key);
      if (result.status === "cancelled") return;
      if (result.status === "failed") {
        Alert.alert("Backup not saved", result.message);
        return;
      }
      let note = "";
      if (weekly) {
        const ok = await startWeekly(result, options, key);
        note = ok
          ? "\n\nOnce a week, when you open OfflineMate, it saves a new copy to this file."
          : "\n\nThe app this file is in doesn't let OfflineMate update it later, so weekly backups aren't on. Try Google Drive or Downloads.";
      }
      onClose(true);
      Alert.alert(
        "Backup saved",
        `${result.name ?? "Your backup"} has ${describeSummary(result.summary)}.${usePassword ? " Only your password opens it." : ""}${note}`,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog onClose={() => !busy && onClose(false)}>
      <Text style={styles.title}>{weeklyFirst ? "Weekly backups" : "Save a backup"}</Text>
      <Text style={styles.body}>
        Saves {what} as one file. Next, choose where: Google Drive, Downloads or another app. Models aren&apos;t included; you can download them again.
      </Text>
      {summary.hasChats ? (
        <OptionSwitch label={`Include chats (${summary.chats})`} value={includeChats} onChange={setIncludeChats} />
      ) : null}
      {summary.hasChats && includeChats && summary.hasPhotos ? (
        <OptionSwitch label={`Include photos from chats (${summary.photos})`} value={includePhotos} onChange={setIncludePhotos} />
      ) : null}
      <OptionSwitch
        label="Protect with a password"
        hint="Recommended. Without it, anyone who gets the file can read it."
        value={usePassword}
        onChange={setUsePassword}
      />
      {usePassword ? (
        <View style={styles.passwords}>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            placeholder="Password"
            placeholderTextColor="#6b7280"
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Backup password"
          />
          <TextInput
            style={styles.input}
            value={again}
            onChangeText={setAgain}
            placeholder="Type it again"
            placeholderTextColor="#6b7280"
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Backup password again"
          />
          <Text style={[styles.hint, password.length > 0 && passwordProblem ? styles.warn : null]}>
            {password.length > 0 && passwordProblem ? passwordProblem : "If you forget it, the backup can't be opened. Nobody can reset it."}
          </Text>
        </View>
      ) : null}
      <OptionSwitch
        label="Save a new copy every week"
        hint="Once a week, when you open the app, OfflineMate replaces this file with a new copy. With Google Drive, Drive keeps the older versions for a while."
        value={weekly}
        onChange={setWeekly}
      />
      <Buttons
        cancel={() => onClose(false)}
        primary="Choose where to save"
        onPrimary={() => void save()}
        busy={busy}
        disabled={passwordProblem !== null}
      />
    </Dialog>
  );
}

function backupDate(ms: number) {
  if (!ms) return "";
  return new Date(ms).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}

/** After a file is picked: unlock it if needed, then add to or replace what's here. */
export function RestoreBackupDialog({
  envelope,
  name,
  onClose,
}: {
  envelope: BackupEnvelope;
  name: string | null;
  onClose: (restored: boolean) => void;
}) {
  const [password, setPassword] = useState("");
  const [content, setContent] = useState<BackupContent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const keepChats = useSettingsStore((s) => s.persistChatHistory);

  // A backup without a password opens straight away. Mounted per file, so state starts empty.
  useEffect(() => {
    if (envelope.encryption) return;
    void unlockBackup(envelope, null).then((r) => {
      if (r.ok) setContent(r.content);
      else setError("This backup is damaged and can't be restored.");
    });
  }, [envelope]);

  const from = backupDate(envelope.createdAt);
  const hasChats = (content ? content.conversations.length : envelope.summary.chats) > 0;

  const unlock = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await unlockBackup(envelope, password);
      if (r.ok) setContent(r.content);
      else setError(r.reason === "wrong-password" ? "Wrong password. Try again." : "This backup is damaged and can't be restored.");
    } finally {
      setBusy(false);
    }
  };

  const restore = async (mode: "add" | "replace") => {
    if (!content) return;
    setBusy(true);
    try {
      const result = await restoreBackup(content, mode);
      onClose(true);
      const added = describeSummary(result.added);
      Alert.alert(
        "Backup restored",
        (added === "nothing"
          ? "Nothing new to add: everything in this backup is already on this phone."
          : `Restored ${added}.`) +
          (result.turnedOnKeepChats ? " “Keep chats after closing the app” is now on, so the restored chats stay." : ""),
      );
    } catch (e) {
      console.warn("[OfflineMate] Restore failed:", e);
      Alert.alert("Not restored", "Something went wrong while restoring. Nothing you had was deleted unless you chose Replace.");
    } finally {
      setBusy(false);
    }
  };

  const confirmReplace = () =>
    Alert.alert(
      "Replace everything?",
      "This deletes the notes, memories and chats on this phone, then restores the backup. It can't be undone.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Replace", style: "destructive", onPress: () => void restore("replace") },
      ],
    );

  return (
    <Dialog onClose={() => !busy && onClose(false)}>
      <Text style={styles.title}>Restore a backup</Text>
      <Text style={styles.body}>
        {name ? `${name}\n` : ""}
        {from ? `Saved ${from}. ` : ""}It has {describeSummary(content ? { notes: content.notes.length, memories: content.memories.length, chats: content.conversations.length, photos: Object.keys(content.images).length } : envelope.summary)}.
      </Text>
      {envelope.encryption && !content ? (
        <>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            placeholder="Backup password"
            placeholderTextColor="#6b7280"
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            onSubmitEditing={() => void unlock()}
            accessibilityLabel="Backup password"
          />
          {error ? <Text style={[styles.hint, styles.warn]}>{error}</Text> : null}
          <Buttons cancel={() => onClose(false)} primary="Unlock" onPrimary={() => void unlock()} busy={busy} disabled={!password} />
        </>
      ) : content ? (
        <>
          <Text style={styles.body}>
            Add keeps everything on this phone and adds what&apos;s missing. Replace deletes the notes, memories and chats on this phone first.
            {hasChats && !keepChats ? " “Keep chats after closing the app” will be turned on, so restored chats stay." : ""}
          </Text>
          <Pressable style={[styles.primary, styles.wide, busy && styles.primaryDisabled]} onPress={() => void restore("add")} disabled={busy} accessibilityRole="button">
            {busy ? <ActivityIndicator color="#f9fafb" /> : <Text style={styles.primaryText}>Add to what&apos;s here</Text>}
          </Pressable>
          <Pressable style={[styles.danger, styles.wide]} onPress={confirmReplace} disabled={busy} accessibilityRole="button">
            <Text style={styles.dangerText}>Replace everything</Text>
          </Pressable>
          <Pressable style={[styles.secondary, styles.wide]} onPress={() => onClose(false)} disabled={busy} accessibilityRole="button">
            <Text style={styles.secondaryText}>Cancel</Text>
          </Pressable>
        </>
      ) : error ? (
        <>
          <Text style={[styles.body, styles.warn]}>{error}</Text>
          <Pressable style={[styles.secondary, styles.wide]} onPress={() => onClose(false)} accessibilityRole="button">
            <Text style={styles.secondaryText}>Close</Text>
          </Pressable>
        </>
      ) : (
        <ActivityIndicator color="#93c5fd" />
      )}
    </Dialog>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "center", alignItems: "center", padding: 16 },
  card: {
    width: "100%",
    maxWidth: DIALOG_MAX_WIDTH,
    maxHeight: "90%",
    backgroundColor: "#0f172a",
    borderWidth: 1,
    borderColor: "#1f2937",
    borderRadius: 12,
  },
  cardContent: { padding: 16, gap: 12 },
  title: { color: "#e5e7eb", fontSize: 18, fontWeight: "700" },
  body: { color: "#cbd5e1", fontSize: 14, lineHeight: 20 },
  hint: { color: "#9ca3af", fontSize: 12, lineHeight: 17, marginTop: 2 },
  warn: { color: "#fcd34d" },
  option: { flexDirection: "row", alignItems: "center", gap: 10 },
  optionText: { flex: 1 },
  optionLabel: { color: "#e5e7eb", fontSize: 15, fontWeight: "600" },
  passwords: { gap: 8 },
  input: {
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#374151",
    borderRadius: 10,
    color: "#f9fafb",
    fontSize: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 48,
  },
  buttons: { flexDirection: "row", gap: 10, marginTop: 4 },
  secondary: { flex: 1, borderWidth: 1, borderColor: "#374151", borderRadius: 10, paddingVertical: 12, alignItems: "center", minHeight: 48, justifyContent: "center" },
  secondaryText: { color: "#cbd5e1", fontWeight: "700" },
  primary: { flex: 1.4, backgroundColor: "#2563eb", borderRadius: 10, paddingVertical: 12, alignItems: "center", minHeight: 48, justifyContent: "center" },
  primaryDisabled: { opacity: 0.5 },
  primaryText: { color: "#f9fafb", fontWeight: "700", textAlign: "center" },
  danger: { borderWidth: 1, borderColor: "#7f1d1d", backgroundColor: "#1f1315", borderRadius: 10, paddingVertical: 12, alignItems: "center", minHeight: 48, justifyContent: "center" },
  dangerText: { color: "#fca5a5", fontWeight: "700" },
  wide: { flex: 0, alignSelf: "stretch" },
});
