import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Modal, Pressable, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import {
  addPlace,
  changeBackup,
  currentSummary,
  makeKey,
  placeName,
  removePlace,
  restoreBackup,
  saveBackup,
  setUpBackup,
  turnOffBackup,
  unlockBackup,
  backupProblem,
  RestoreError,
} from "@/backup/backup-service";
import { describeSummary, MIN_PASSWORD_LENGTH, type BackupContent, type BackupEnvelope } from "@/backup/backup-format";
import { useBackupStore, type BackupPlace } from "@/stores/backup-store";
import { PLACE_OPTIONS, type PlaceOption } from "@/backup/backup-places";
import { useSettingsStore } from "@/stores/settings-store";
import { DIALOG_MAX_WIDTH } from "@/utils/layout";

/** The help for each choice, behind its ⓘ button, so the dialogs show only short labels. */
export const BACKUP_HELP = {
  setUp: {
    title: "Backup",
    body: "OfflineMate saves a copy of your notes, memories and, if you choose, your chats as a file in the place you pick. Models aren't included; you can download them again.\n\nIf you pick Google Drive, Dropbox or OneDrive, that app uploads the file to its cloud, and does it again every time OfflineMate saves a new copy, including the weekly ones, without asking. Its own privacy policy applies. OfflineMate has no server and never receives your backup.",
  },
  chats: {
    title: "Chats",
    body: "Includes your chats in the backup. Photos you sent in chats can be included too; they make the file bigger.",
  },
  weekly: {
    title: "Back up every week",
    body: "When you open OfflineMate and a week has passed since the last backup, it saves a new copy to every place. Copies in Google Drive, Dropbox or OneDrive are uploaded to that cloud automatically. Google Drive keeps older versions for a while.",
  },
  password: {
    title: "Password",
    body: "Encrypts the backup on your phone, so only your password opens it. Without one, anyone who gets the file can read it.\n\nOne password covers every place. If you change it and tap Save, a new copy is saved over each file, so only the new password opens them. Older versions that Google Drive keeps still need the old one.\n\nIf you forget the password, the backup can't be opened. Nobody can reset it.",
  },
  places: {
    title: "Places",
    body: "Each backup saves a copy to every place here. Keeping it in two places, such as Google Drive and Downloads, means one copy is left if the other is lost. Removing a place doesn't delete its file.",
  },
  restore: {
    title: "Restore",
    body: "Add to this phone keeps everything here and adds what's missing from the backup. Replace everything deletes the notes, memories and chats on this phone first.\n\nRestoring chats turns on “Keep chats after closing the app”, so they stay.",
  },
} as const;

export function Info({ help }: { help: { title: string; body: string } }) {
  return (
    <Pressable onPress={() => Alert.alert(help.title, help.body)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`About ${help.title}`}>
      <Ionicons name="information-circle-outline" size={20} color="#9ca3af" />
    </Pressable>
  );
}

function OptionSwitch({
  label,
  help,
  value,
  onChange,
}: {
  label: string;
  help?: { title: string; body: string };
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <View style={styles.option}>
      <Text style={styles.optionLabel} onPress={() => onChange(!value)}>
        {label}
      </Text>
      {help ? <Info help={help} /> : null}
      <Switch value={value} onValueChange={onChange} trackColor={{ false: "#374151", true: "#2563eb" }} thumbColor="#f9fafb" accessibilityLabel={label} />
    </View>
  );
}

function Dialog({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  return (
    <Modal visible transparent statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
        <View style={styles.card}>
          {/* Scrolls the box being typed in into view, so a small phone's keyboard doesn't hide it. */}
          <KeyboardAwareScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.cardContent} bottomOffset={24}>
            {children}
          </KeyboardAwareScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Title({ text, help }: { text: string; help?: { title: string; body: string } }) {
  return (
    <View style={styles.titleRow}>
      <Text style={styles.title}>{text}</Text>
      {help ? <Info help={help} /> : null}
    </View>
  );
}

function Buttons({ cancel, primary, onPrimary, busy, disabled }: { cancel: () => void; primary: string; onPrimary: () => void; busy?: boolean; disabled?: boolean }) {
  return (
    <View style={styles.buttons}>
      <Pressable style={styles.secondary} onPress={cancel} disabled={busy} accessibilityRole="button">
        <Text style={styles.secondaryText}>Cancel</Text>
      </Pressable>
      <Pressable style={[styles.primary, (disabled || busy) && styles.primaryDisabled]} onPress={onPrimary} disabled={disabled || busy} accessibilityRole="button">
        {busy ? <ActivityIndicator color="#f9fafb" /> : <Text style={styles.primaryText}>{primary}</Text>}
      </Pressable>
    </View>
  );
}

/** "Where to keep it?": the cloud apps on this phone, the phone itself, or anywhere else. */
function PlacePicker({ onPick, onBack, busy }: { onPick: (option: PlaceOption) => void; onBack: () => void; busy: boolean }) {
  return (
    <>
      <Text style={styles.title}>Where to keep it?</Text>
      {PLACE_OPTIONS.map((o) => (
        <Pressable key={o.choice} style={styles.placeChoice} onPress={() => onPick(o)} disabled={busy} accessibilityRole="button">
          <Ionicons name={o.icon} size={22} color="#93c5fd" />
          <View style={styles.placeText}>
            <Text style={styles.choiceLabel}>{o.label}</Text>
            <Text style={styles.hint}>{o.hint}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#6b7280" />
        </Pressable>
      ))}
      {busy ? <ActivityIndicator color="#93c5fd" /> : null}
      <Pressable style={[styles.secondary, styles.wide]} onPress={onBack} disabled={busy} accessibilityRole="button">
        <Text style={styles.secondaryText}>Back</Text>
      </Pressable>
    </>
  );
}

const placeTitle = (place: BackupPlace) => [placeName(place), place.name].filter((x, i, a) => x && a.indexOf(x) === i).join(" · ");

/**
 * "Set up backup" (first time: what's in it, weekly, a password, then where it goes) and "Backup settings" (the
 * same choices plus the places it's kept). Mount it only while it's open, so each time starts fresh.
 */
export function BackupSettingsDialog({ onClose }: { onClose: () => void }) {
  const current = useBackupStore((s) => s.backup);
  const [changing] = useState(current !== null);
  const [summary] = useState(currentSummary);
  const [includeChats, setIncludeChats] = useState(current?.includeChats ?? true);
  const [includePhotos, setIncludePhotos] = useState(current?.includePhotos ?? true);
  const [usePassword, setUsePassword] = useState(current?.encrypted ?? true);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [weekly, setWeekly] = useState(current?.weekly ?? true);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState<null | "setup" | "add">(null);

  // When changing settings, an empty password keeps the current one.
  const keepPassword = changing && !!current?.encrypted && usePassword && password === "" && again === "";
  const passwordProblem =
    !usePassword || keepPassword
      ? null
      : password.length < MIN_PASSWORD_LENGTH
        ? `At least ${MIN_PASSWORD_LENGTH} characters`
        : password !== again
          ? "The passwords don't match"
          : null;
  const chats = summary.hasChats && includeChats;
  const options = { includeChats: chats, includePhotos: chats && includePhotos, weekly };
  const newKey = async () => (usePassword && !keepPassword ? makeKey(password) : null);
  const keyChoice = async () => (keepPassword ? undefined : await newKey());

  const setUp = async (place: PlaceOption) => {
    setBusy(true);
    try {
      const key = await newKey();
      const result = await saveBackup(options, key, place.initialUri);
      if (result.status === "cancelled") return;
      setPicking(null);
      if (result.status === "failed") {
        Alert.alert("Not backed up", result.message);
        return;
      }
      const kept = await setUpBackup(result, options, key, weekly);
      onClose();
      if (!kept) Alert.alert("Saved once", "That app won't let OfflineMate update the file. To keep backing up, choose Google Drive or Downloads.");
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      const run = await changeBackup(options, await keyChoice());
      onClose();
      const problem = backupProblem(run);
      if (problem) Alert.alert("Settings saved", `But the backup to ${run.failed.join(", ")} didn't work. ${problem}`);
    } finally {
      setBusy(false);
    }
  };

  const add = async (place: PlaceOption) => {
    setBusy(true);
    try {
      // The new place gets a copy with the saved settings. Edits in this dialog are only kept if you press Save,
      // which then backs up to every place, the new one included.
      const result = await addPlace(place.initialUri);
      if (result !== "cancelled") setPicking(null);
      if (result === "failed") Alert.alert("Not added", "The backup couldn't be saved there. Try another place.");
      if (result === "not-kept") Alert.alert("Not added", "That app won't let OfflineMate update the file. Choose Google Drive or Downloads.");
    } finally {
      setBusy(false);
    }
  };

  const remove = (place: BackupPlace) =>
    Alert.alert("Remove this place?", "Its file isn't deleted.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => removePlace(place.uri) },
    ]);

  const confirmTurnOff = () =>
    Alert.alert("Turn off backup?", "Your backup files aren't deleted, and you can still restore from them.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Turn off",
        style: "destructive",
        onPress: () => {
          void turnOffBackup();
          onClose();
        },
      },
    ]);

  const places = current?.places ?? [];

  if (picking) {
    return (
      <Dialog onClose={() => !busy && setPicking(null)}>
        <PlacePicker busy={busy} onBack={() => setPicking(null)} onPick={(o) => void (picking === "setup" ? setUp(o) : add(o))} />
      </Dialog>
    );
  }

  return (
    <Dialog onClose={() => !busy && onClose()}>
      <Title text={changing ? "Backup settings" : "Set up backup"} help={BACKUP_HELP.setUp} />
      {summary.hasChats ? <OptionSwitch label="Chats" help={BACKUP_HELP.chats} value={includeChats} onChange={setIncludeChats} /> : null}
      {chats && summary.hasPhotos ? <OptionSwitch label="Photos in chats" value={includePhotos} onChange={setIncludePhotos} /> : null}
      <OptionSwitch label="Back up every week" help={BACKUP_HELP.weekly} value={weekly} onChange={setWeekly} />
      <OptionSwitch label="Password" help={BACKUP_HELP.password} value={usePassword} onChange={setUsePassword} />
      {usePassword ? (
        <View style={styles.passwords}>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            placeholder={changing && current?.encrypted ? "New password (optional)" : "Password"}
            placeholderTextColor="#6b7280"
            secureTextEntry
            // On wide screens (foldables, tablets in landscape), keep the dialog visible while typing.
            disableFullscreenUI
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
            // On wide screens (foldables, tablets in landscape), keep the dialog visible while typing.
            disableFullscreenUI
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Backup password again"
          />
          {/* Mismatch only once the second box has something in it; until then, say what's needed. */}
          {password.length > 0 && passwordProblem && (password.length < MIN_PASSWORD_LENGTH || again.length > 0) ? (
            <Text style={styles.warn}>{passwordProblem}</Text>
          ) : passwordProblem && password.length === 0 ? (
            <Text style={styles.hint}>Type a password, or turn Password off.</Text>
          ) : null}
        </View>
      ) : null}

      {changing ? (
        <View style={styles.places}>
          <View style={styles.titleRow}>
            <Text style={styles.sectionLabel}>Kept in</Text>
            <Info help={BACKUP_HELP.places} />
          </View>
          {places.map((place) => (
            <View key={place.uri} style={styles.place}>
              <Text style={styles.placeText} numberOfLines={1}>
                {placeTitle(place)}
              </Text>
              {places.length > 1 ? (
                <Pressable onPress={() => remove(place)} disabled={busy} accessibilityRole="button" accessibilityLabel={`Remove ${placeTitle(place)}`} style={styles.linkButton}>
                  <Text style={styles.dangerText}>Remove</Text>
                </Pressable>
              ) : null}
            </View>
          ))}
          <Pressable onPress={() => setPicking("add")} disabled={busy} accessibilityRole="button" style={styles.linkButton}>
            <Text style={styles.linkText}>+ Add place</Text>
          </Pressable>
        </View>
      ) : null}

      <Buttons
        cancel={() => onClose()}
        primary={changing ? "Save" : "Choose where to save"}
        onPrimary={() => (changing ? void save() : setPicking("setup"))}
        busy={busy}
        disabled={passwordProblem !== null}
      />
      {changing ? (
        <Pressable onPress={confirmTurnOff} disabled={busy} accessibilityRole="button" style={[styles.linkButton, styles.center]}>
          <Text style={styles.dangerText}>Turn off backup</Text>
        </Pressable>
      ) : null}
    </Dialog>
  );
}

function backupDate(ms: number) {
  if (!ms) return "";
  return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** After a file is picked: unlock it if needed, then add to this phone or replace everything. */
const TOO_BIG_TO_OPEN = "This backup is too big to open with the memory free now. Close other apps, then try again.";

export function RestoreBackupDialog({ envelope, onClose }: { envelope: BackupEnvelope; name?: string | null; onClose: (restored: boolean) => void }) {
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
      else setError(r.reason === "too-big" ? TOO_BIG_TO_OPEN : "This backup is damaged.");
    });
  }, [envelope]);

  const what = describeSummary(
    content
      ? { notes: content.notes.length, memories: content.memories.length, chats: content.conversations.length, photos: Object.keys(content.images).length }
      : envelope.summary,
  );

  const unlock = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await unlockBackup(envelope, password);
      if (r.ok) setContent(r.content);
      else
        setError(
          r.reason === "wrong-password" ? "Wrong password" : r.reason === "too-big" ? TOO_BIG_TO_OPEN : "This backup is damaged.",
        );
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
      Alert.alert("Restored", added === "nothing" ? "Everything in this backup was already here." : `Added ${added}.`);
    } catch (e) {
      console.warn("[OfflineMate] Restore failed:", e);
      // Since 0.15.0 a failed database step changes nothing, even with Replace; a later step can leave part of it in.
      Alert.alert(
        "Not restored",
        e instanceof RestoreError && e.changed
          ? "Only part of the backup was restored. Check your notes and chats, then try again."
          : "Something went wrong, so nothing on this phone was changed. If the phone is nearly full, free some space and try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  const confirmReplace = () =>
    Alert.alert("Replace everything?", "The notes, memories and chats on this phone are deleted first. This can't be undone.", [
      { text: "Cancel", style: "cancel" },
      { text: "Replace", style: "destructive", onPress: () => void restore("replace") },
    ]);

  return (
    <Dialog onClose={() => !busy && onClose(false)}>
      <Title text="Restore backup" help={BACKUP_HELP.restore} />
      <Text style={styles.body}>
        {backupDate(envelope.createdAt)}
        {envelope.createdAt ? " · " : ""}
        {what}
      </Text>
      {envelope.encryption && !content ? (
        <>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            placeholder="Password"
            placeholderTextColor="#6b7280"
            secureTextEntry
            // On wide screens (foldables, tablets in landscape), keep the dialog visible while typing.
            disableFullscreenUI
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            onSubmitEditing={() => void unlock()}
            accessibilityLabel="Backup password"
          />
          {busy ? <Text style={styles.hint}>Checking…</Text> : error ? <Text style={styles.warn}>{error}</Text> : null}
          <Buttons cancel={() => onClose(false)} primary="Unlock" onPrimary={() => void unlock()} busy={busy} disabled={!password} />
        </>
      ) : content ? (
        <>
          {content.conversations.length > 0 && !keepChats ? <Text style={styles.hint}>Turns on &ldquo;Keep chats after closing the app&rdquo;.</Text> : null}
          <Pressable style={[styles.primary, styles.wide, busy && styles.primaryDisabled]} onPress={() => void restore("add")} disabled={busy} accessibilityRole="button">
            {busy ? <ActivityIndicator color="#f9fafb" /> : <Text style={styles.primaryText}>Add to this phone</Text>}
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
          <Text style={styles.warn}>{error}</Text>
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
  cardContent: { padding: 16, gap: 14 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { color: "#e5e7eb", fontSize: 18, fontWeight: "700" },
  body: { color: "#cbd5e1", fontSize: 14, lineHeight: 20 },
  hint: { color: "#9ca3af", fontSize: 13 },
  warn: { color: "#fcd34d", fontSize: 13 },
  option: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 40 },
  optionLabel: { flex: 1, color: "#e5e7eb", fontSize: 15, fontWeight: "600" },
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
  places: { gap: 4, borderTopWidth: 1, borderTopColor: "#1f2937", paddingTop: 12 },
  sectionLabel: { color: "#93c5fd", fontSize: 12, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.5 },
  place: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 40 },
  placeText: { flex: 1, color: "#e5e7eb", fontSize: 14 },
  buttons: { flexDirection: "row", gap: 10 },
  secondary: { flex: 1, borderWidth: 1, borderColor: "#374151", borderRadius: 10, alignItems: "center", minHeight: 48, justifyContent: "center" },
  secondaryText: { color: "#cbd5e1", fontWeight: "700" },
  primary: { flex: 1.4, backgroundColor: "#2563eb", borderRadius: 10, alignItems: "center", minHeight: 48, justifyContent: "center" },
  primaryDisabled: { opacity: 0.5 },
  primaryText: { color: "#f9fafb", fontWeight: "700", textAlign: "center" },
  danger: { borderWidth: 1, borderColor: "#7f1d1d", backgroundColor: "#1f1315", borderRadius: 10, alignItems: "center", minHeight: 48, justifyContent: "center" },
  dangerText: { color: "#fca5a5", fontWeight: "700" },
  wide: { flex: 0, alignSelf: "stretch" },
  linkButton: { paddingVertical: 10, minHeight: 44, justifyContent: "center" },
  linkText: { color: "#93c5fd", fontWeight: "700" },
  center: { alignSelf: "center" },
  choiceLabel: { color: "#e5e7eb", fontSize: 15, fontWeight: "600" },
  placeChoice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#1f2937",
    backgroundColor: "#111827",
  },
});
